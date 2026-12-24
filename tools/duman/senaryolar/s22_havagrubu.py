# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s22: ucak gemisinin hava grubu
# (SPEC-v22 3). Puanlar ve sayilar soyut oyun degeridir. Kriz Masasi 1280 px'te:
#  - Savas sekmesinde "Kategoriden baslat" ile ucak gemisi, savas ucagi ve helikopter turleri olusturur; tur kartinda adlari
#    (F/A-18E, MH-60R) ve geminin kapasitesini (gemi basina en cok 20 hava araci) yazar
#  - denizdeki bir ikona (Gorev Grubu, hazirlik islemi) bir ucak gemisi verilir; ikonun Birlikler bolumundeki "Hava grubu"
#    bolumunden 12 F/A-18E ve 6 MH-60R yuklenir, gosterge "18/20" der
#  - helikopter sayisi 9 yapilinca kapasite asilir: iki dilli uyari gorunur, yama gitmez (sayi 6 kalir)
#  - ikondan "Catisma baslat" ile B Ordusuna karsi pencere acilir; "Ucak gemisinden kalkacak hava araclari" bolumunde F/A-18E
#    klavyeyle 0 yapilir (yalniz helikopterler kalkar). 375 px'te bolum pencereye sigar
#  - "Uzaktan vur" penceresinde de F/A-18E 0: Tab odagi helikopter kutusuna gecirir, saldiri "Uçak gemisi hava saldırısı",
#    tabloda F/A-18E kalkan 0; uygulanmayan rapor hava grubunu degistirmez
#  - catisma raporunda tur tur tablo: F/A-18E gemide 12, kalkan 0; MH-60R kalkan > 0. 375 px'te tablo kart olur
#  - rapor uygulaninca dusurulen ve gemiyle giden helikopterler gemiden duser, kalkmayan F/A-18E'ler 12 kalir
#  - hazir katalogdan Nimitz sinifi eklenir, yeni bir ikona verilir; "Onerilen hava grubunu ekle" katalogun onerdigi
#    hava araclarini (komitede olmayan turleri katalogdan ekleyerek) gemiye yukler, gosterge "toplam/airWingMax" der
#  - klavye (duzeltme U-5, U-6): "Katalogdan sec" ayri dugme; sayi degisip Tab ile odak sil dugmesinde kalir, Enter turu
#    cikarir ve odak sonraki turun sil dugmesine gecer
# Kabine A delegesinin cercevelerinde, DOM'unda ve deposunda rapor tablosu yok.
import re
import time

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, ad_kalip, sec

TURLER_JS = "() => (window.zorbyStore.raw.unitTypes || []).map((u) => ({ id: u.id, category: u.category, name: u.name, airWingMax: u.airWingMax ?? null }))"
OGE_JS = """(baslik) => { const it = (window.zorbyStore.raw.items || []).find((i) => i.title === baslik);
  return it ? { id: it.id, layerId: it.layerId, factionId: it.factionId || null,
    forces: (it.forces || []).map((f) => ({ typeId: f.typeId, count: f.count })) } : null; }"""
HAVA_JS = """([baslik, gemi]) => { const it = (window.zorbyStore.raw.items || []).find((i) => i.title === baslik);
  const f = it && (it.forces || []).find((x) => x.typeId === gemi);
  return f && Array.isArray(f.embarked) ? Object.fromEntries(f.embarked.map((e) => [e.typeId, e.count])) : null; }"""
SIRA_JS = """([baslik, gemi]) => { const it = (window.zorbyStore.raw.items || []).find((i) => i.title === baslik);
  const f = it && (it.forces || []).find((x) => x.typeId === gemi);
  return f && Array.isArray(f.embarked) ? f.embarked.map((e) => ({ typeId: e.typeId, count: e.count })) : []; }"""
SON_RAPOR_JS = """() => { const b = window.zorbyStore.raw.battles || []; const x = b[b.length - 1];
  return x ? { id: x.id, applied: !!x.applied } : null; }"""
# 375 px: bolumun her kutusu pencerede, belge yana kaymaz
SIG_JS = """(sec) => { const b = document.querySelector(sec); if (!b) return 'bölüm yok / no section';
  const w = window.innerWidth;
  const disari = [...b.querySelectorAll('input, legend, .bat-sortie-name')].filter((n) => { const r = n.getBoundingClientRect();
    return r.width > 0 && (r.left < -1 || r.right > w + 1); }).length;
  if (disari) return `pencere dışında ${disari} öğe / ${disari} elements off screen`;
  if (document.documentElement.scrollWidth > w + 1) return `belge yatay taşıyor / page overflows ${document.documentElement.scrollWidth}`;
  return null; }"""
DAR_JS = """(sec) => { const t = document.querySelector(sec); if (!t) return 'tablo yok / no table';
  const w = window.innerWidth;
  const disari = [...t.querySelectorAll('td')].filter((td) => { const r = td.getBoundingClientRect();
    return r.width > 0 && (r.left < -1 || r.right > w + 1); }).length;
  if (disari) return `pencere dışında ${disari} hücre / ${disari} cells off screen`;
  if (document.documentElement.scrollWidth > w + 1) return `belge yatay taşıyor / page overflows ${document.documentElement.scrollWidth}`;
  const etiketsiz = [...t.querySelectorAll('td.num')].filter((td) => !td.dataset.label).length;
  return etiketsiz ? `etiketsiz ${etiketsiz} / ${etiketsiz} unlabelled` : null; }"""
# Hazir katalogdaki gemi kaydi ve onerdigi hava grubu (uygulama kopyasi public/data/katalog.json)
KATALOG_GEMI_JS = """async (id) => { const k = await (await fetch('/data/katalog.json')).json();
  const r = k.records.find((x) => x.id === id);
  return r ? { airWingMax: r.airWingMax, suggestedWing: r.suggestedWing,
    kategori: Object.fromEntries((r.suggestedWing || []).map((w) => [w.catalogId, (k.records.find((x) => x.id === w.catalogId) || {}).category])) } : null; }"""
BAGLI_JS = "() => (window.zorbyStore.raw.unitTypes || []).filter((u) => u.catalogId).map((u) => ({ id: u.id, catalogId: u.catalogId, category: u.category }))"
KATALOG_GEMI = 'carrier-nimitz'
KAPASITE = 20
JET = 12
HELI = 6


def tur_olustur(masa, kategori):
    ilk = masa.evaluate(TURLER_JS)
    masa.locator(S['kategoriden_baslat']).select_option(kategori)
    ortak.bekle(masa, lambda: len(masa.evaluate(TURLER_JS)) == len(ilk) + 1, ne=f'{kategori} türü eklendi / type added')
    tur = [u for u in masa.evaluate(TURLER_JS) if u['id'] not in {x['id'] for x in ilk}][0]
    if tur['category'] != kategori:
        raise SenaryoHatasi(f'yeni türün kategorisi / category of the new type: {tur}')
    return tur


def kart_alani(masa, tur, alan, deger):
    # "Kategoriden baslat" yeni turun kartini kendisi acar (war.js createType); kart acilinca kutuya yazilir, Tab ile odak
    # cikar (change). Karta tiklanmaz: acilis yanitindan once tiklamak karti kapatabilir
    bas = masa.locator(sec('tur_alani', id=tur['id'], alan='head'))
    ortak.bekle(masa, lambda: bas.count() and bas.get_attribute('aria-expanded') == 'true', ne='tür kartı açık / type card open')
    kutu = masa.locator(sec('tur_alani', id=tur['id'], alan=alan))
    kutu.wait_for()
    kutu.scroll_into_view_if_needed()
    kutu.fill(deger)
    kutu.press('Tab')


def tur_bul(masa, tur_id):
    return [u for u in masa.evaluate(TURLER_JS) if u['id'] == tur_id][0]


def sayi_yaz(masa, kutu, deger):
    # Klavye: kutu bosaltilir, sayi yazilir, Tab ile change
    kutu.click()
    kutu.press('Control+A')
    masa.keyboard.type(str(deger))
    masa.keyboard.press('Tab')


def dar(masa, js, secici, ne):
    masa.set_viewport_size({'width': 375, 'height': 812})
    durum = {'son': None}

    def sigdi_mi():
        durum['son'] = masa.evaluate(js, secici)
        return durum['son'] is None

    try:
        ortak.bekle(masa, sigdi_mi, ne=f'{ne} 375 px')
    except Exception as e:  # noqa: BLE001 aciklamali hata
        raise SenaryoHatasi(f'{ne} 375 px: {durum["son"]}') from e
    finally:
        masa.set_viewport_size({'width': 1280, 'height': 860})


def bildirimleri_kapat(p):
    for x in p.locator(S['bildirim_kapat']).all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001 bildirim kendiliginden kapandi
            pass


def kos(o):
    _, masa, _ = o.baglam('masa', boyut=(1280, 860))
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')

    # 1. Turler sifirdan: ucak gemisi (kapasite 20), F/A-18E (savas ucagi), MH-60R (helikopter)
    masa.locator(sec('sekme', ad='war')).click()
    bolum = masa.locator(sec('savas_bolum', ad='catalog'))
    bolum.wait_for()
    if bolum.get_attribute('open') is None:
        bolum.locator('summary').click()
    gemi = tur_olustur(masa, 'carrier')
    kart_alani(masa, gemi, 'airWingMax', str(KAPASITE))
    ortak.bekle(masa, lambda: tur_bul(masa, gemi['id'])['airWingMax'] == KAPASITE, ne='kapasite kartta / capacity on the card')
    jet = tur_olustur(masa, 'fighter')
    kart_alani(masa, jet, 'name', 'F/A-18E')
    heli = tur_olustur(masa, 'helicopter')
    kart_alani(masa, heli, 'name', 'MH-60R')
    ortak.bekle(masa, lambda: tur_bul(masa, jet['id'])['name'] == 'F/A-18E' and tur_bul(masa, heli['id'])['name'] == 'MH-60R',
                ne='tür adları / type names')

    # 2. Denizde bir ikon (Gorev Grubu, Akdeniz; B Ordusuna yaklasik 50 km) ve bir ucak gemisi; B Ordusuna hava savunmasi
    a = masa.evaluate(OGE_JS, 'A Ordusu')
    b = masa.evaluate(OGE_JS, 'B Ordusu')
    manpads = [u for u in masa.evaluate(TURLER_JS) if u['category'] == 'manpads'][0]
    o.hazirla('islemler', {'islemler': [
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': a['layerId'], 'factionId': a['factionId'], 'title': 'Görev Grubu',
                                         'geometry': {'type': 'Point', 'coordinates': [35.05, 33.25]},
                                         'forces': [{'typeId': gemi['id'], 'count': 1}]}},
        {'kind': 'item:update', 'id': b['id'], 'patch': {'forces': b['forces'] + [{'typeId': manpads['id'], 'count': 30}]}},
    ]})
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, 'Görev Grubu') is not None, ne='görev grubu / task group')

    # 3. Ikonun Hava grubu bolumu: 12 F/A-18E ve 6 MH-60R, gosterge 18/20
    masa.locator(sec('sekme', ad='layers')).click()
    masa.locator(S['oge_satiri'] + '[title$=": Görev Grubu"]').click()
    ekle = masa.locator(sec('hava_grubu_ekle', gemi=gemi['id']))
    ekle.wait_for()
    for tur, n in ((jet, JET), (heli, HELI)):
        ekle.select_option(tur['id'])
        kutu = masa.locator(sec('hava_grubu_sayi', gemi=gemi['id'], tur=tur['id']))
        kutu.wait_for()
        ortak.bekle(masa, lambda: (masa.evaluate(HAVA_JS, ['Görev Grubu', gemi['id']]) or {}).get(tur['id']) == 1, ne=f'{tur["name"]} eklendi / added')
        sayi_yaz(masa, kutu, n)
        ortak.bekle(masa, lambda: (masa.evaluate(HAVA_JS, ['Görev Grubu', gemi['id']]) or {}).get(tur['id']) == n, ne=f'{tur["name"]} {n}')
    yuk = masa.locator(S['hava_grubu_yuk'])
    ortak.bekle(masa, lambda: yuk.inner_text().strip() == f'{JET + HELI}/{KAPASITE}', ne='kapasite göstergesi / capacity indicator')

    # 4. Kapasite asimi: 12 + 9 = 21/20; uyari gorunur, yama gitmez, kutu eski sayiya doner
    kutu = masa.locator(sec('hava_grubu_sayi', gemi=gemi['id'], tur=heli['id']))
    sayi_yaz(masa, kutu, 9)
    uyari = masa.locator(S['hava_grubu_uyari'])
    beklenen = (ad('kapasite_asimi', u=JET + 9, m=KAPASITE), ad('kapasite_asimi', 'en', u=JET + 9, m=KAPASITE))
    ortak.bekle(masa, lambda: uyari.is_visible() and any(x in uyari.inner_text() for x in beklenen), ne='kapasite uyarısı / capacity warning')
    if uyari.get_attribute('role') != 'alert':
        raise SenaryoHatasi('uyarı ekran okuyucuya duyurulmuyor / the warning is not announced')
    ortak.bekle(masa, lambda: kutu.input_value() == str(HELI), ne='kutu eski sayıda / box back to the old count')
    if masa.evaluate(HAVA_JS, ['Görev Grubu', gemi['id']]) != {jet['id']: JET, heli['id']: HELI}:
        raise SenaryoHatasi(f'kapasiteyi aşan yama gitti / the over-capacity patch was sent: {masa.evaluate(HAVA_JS, ["Görev Grubu", gemi["id"]])}')

    oge = masa.evaluate(OGE_JS, 'Görev Grubu')

    # 5. Uzaktan vur: F/A-18E 0 (klavye; Tab odagi helikopter kutusuna gecirir), yalniz helikopterler vurur. Rapor uygulanmaz
    masa.locator(sec('sekme', ad='war')).click()
    masa.get_by_role('button', name=ad_kalip('uzaktan_vur')).first.click()
    p = masa.locator(S['pencere'])
    kolonlar = p.locator(S['catisma_kolon'])
    kolonlar.first.wait_for()
    for i, baslik, tip in ((0, 'Görev Grubu', 'checkbox'), (1, 'B Ordusu', 'radio')):
        kolonlar.nth(i).locator(S['catisma_oge']).filter(has=masa.locator(S['catisma_oge_adi'], has_text=re.compile(f'^{re.escape(baslik)}$')))             .first.locator(f'input[type={tip}]').check()
    jet_kutu = p.locator(sec('sorti_kutusu', oge=oge['id'], gemi=gemi['id'], tur=jet['id']))
    heli_kutu = p.locator(sec('sorti_kutusu', oge=oge['id'], gemi=gemi['id'], tur=heli['id']))
    jet_kutu.wait_for()
    sayi_yaz(masa, jet_kutu, 0)
    ortak.bekle(masa, lambda: heli_kutu.evaluate('(n) => document.activeElement === n'), ne='Tab sonraki kutuya / Tab to the next box')
    dugme = p.get_by_role('button', name=ad('simule_et'), exact=True)
    ortak.bekle(masa, lambda: dugme.is_enabled(), ne='simüle et açık / simulate enabled')
    bildirimleri_kapat(masa)
    t0 = time.perf_counter()
    dugme.click()
    rapor = masa.locator(S['rapor_penceresi'])
    rapor.wait_for(timeout=15000)
    o.olc('vurus_raporu', (time.perf_counter() - t0) * 1000, hedef=5000)
    cip = rapor.locator(S['rapor_turu']).inner_text().strip()
    if not ad_kalip('ucakgemisi_saldirisi').match(cip):
        raise SenaryoHatasi(f'saldırı adı / attack name: {cip}')
    satirlar = rapor.locator(S['rapor_hava_grubu_satir'])
    ortak.bekle(masa, lambda: satirlar.count() == 2, ne='vuruş tablosu iki satır / strike table two rows')
    j = [x.strip() for x in satirlar.nth(0).locator('td').all_inner_texts()]
    h = [x.strip() for x in satirlar.nth(1).locator('td').all_inner_texts()]
    if j[2] != '0' or h[2] == '0':
        raise SenaryoHatasi(f'uzaktan vuruşta kalkış seçimi / take-off choice in the strike: {j}, {h}')
    rapor.get_by_role('button', name=ad_kalip('kapat')).last.click()
    rapor.wait_for(state='detached')
    if masa.evaluate(HAVA_JS, ['Görev Grubu', gemi['id']]) != {jet['id']: JET, heli['id']: HELI}:
        raise SenaryoHatasi('uygulanmayan rapor hava grubunu değiştirdi / an unapplied report changed the air wing')

    # 6. Catisma baslat: B Ordusuna karsi; yalniz helikopterler kalkar (F/A-18E klavyeyle 0). Tohum her simulasyonda rastgele:
    # tek adimda hic helikopter dusmeyebilir. O zaman rapor uygulanmadan kapatilir (5. adim: hava grubunu degistirmez) ve catisma
    # yeniden baslatilir, en cok bes kez
    def hucreler(satirlar, i):
        return [x.strip() for x in satirlar.nth(i).locator('td').all_inner_texts()]

    def sayi(x):
        return int(x.replace('.', '').replace(',', ''))

    for deneme in range(5):
        masa.locator('#inspector').get_by_role('button', name=ad_kalip('catisma_baslat')).click()
        p = masa.locator(S['pencere'])
        kolonlar = p.locator(S['catisma_kolon'])
        kolonlar.first.wait_for()
        satir = kolonlar.nth(1).locator(S['catisma_oge']).filter(has=masa.locator(S['catisma_oge_adi'], has_text=re.compile('^B Ordusu$')))
        satir.first.locator('input[type=checkbox]').check()
        jet_kutu = p.locator(sec('sorti_kutusu', oge=oge['id'], gemi=gemi['id'], tur=jet['id']))
        heli_kutu = p.locator(sec('sorti_kutusu', oge=oge['id'], gemi=gemi['id'], tur=heli['id']))
        jet_kutu.wait_for()
        if jet_kutu.input_value() != str(JET) or heli_kutu.input_value() != str(HELI):
            raise SenaryoHatasi(f'varsayılan hepsi değil / default is not all: {jet_kutu.input_value()}, {heli_kutu.input_value()}')
        sayi_yaz(masa, jet_kutu, 0)
        ortak.bekle(masa, lambda: jet_kutu.input_value() == '0', ne='F/A-18E 0')
        # Tek adim: helikopterlerin bir kismi duser, kalan sayi gemideki - dusen - giden olarak sinanabilir
        adim = p.get_by_label(ad_kalip('adim_sayisi'))
        adim.fill('1')
        if deneme == 0:
            dar(masa, SIG_JS, S['sorti_bolumu'], 'sorti bölümü / sortie section')
        dugme = p.get_by_role('button', name=ad('simule_et'), exact=True)
        ortak.bekle(masa, lambda: dugme.is_enabled(), ne='simüle et açık / simulate enabled')
        bildirimleri_kapat(masa)
        t0 = time.perf_counter()
        dugme.click()
        rapor = masa.locator(S['rapor_penceresi'])
        rapor.wait_for(timeout=30000)
        o.olc('hava_grubu_raporu', (time.perf_counter() - t0) * 1000, hedef=10000)

        # 7. Rapor: tur tur tablo
        satirlar = rapor.locator(S['rapor_hava_grubu_satir'])
        ortak.bekle(masa, lambda: satirlar.count() == 2, ne='hava grubu tablosu iki satır / air wing table two rows')
        j, h = hucreler(satirlar, 0), hucreler(satirlar, 1)
        if not j[0].endswith('F/A-18E') or not h[0].endswith('MH-60R'):
            raise SenaryoHatasi(f'tür adları / type names: {j[0]}, {h[0]}')
        if sayi(j[1]) != JET or sayi(j[2]) != 0 or sayi(j[3]) != 0:
            raise SenaryoHatasi(f'kalkmayan F/A-18E / F/A-18E that stayed aboard: {j}')
        if sayi(h[1]) != HELI or sayi(h[2]) < 1:
            raise SenaryoHatasi(f'helikopterler kalkmadı / helicopters did not take off: {h}')
        if sayi(h[3]) >= 1:
            break
        rapor.get_by_role('button', name=ad_kalip('kapat')).last.click()
        rapor.wait_for(state='detached')
        if masa.evaluate(HAVA_JS, ['Görev Grubu', gemi['id']]) != {jet['id']: JET, heli['id']: HELI}:
            raise SenaryoHatasi('uygulanmayan rapor hava grubunu değiştirdi / an unapplied report changed the air wing')
    dusen, giden = sayi(h[3]), sayi(h[4])
    o.olc('dusen_helikopter', dusen, birim='')
    o.olc('catisma_denemesi', deneme + 1, birim='')
    if dusen < 1:
        raise SenaryoHatasi(f'30 MANPADS karşısında beş denemede helikopter düşmedi / no helicopter lost against 30 MANPADS in five tries: {h}')
    dar(masa, DAR_JS, 'section.rep-wing table', 'hava grubu tablosu / air wing table')

    # 8. Uygulama: dusen ve gemiyle giden helikopterler gemiden duser, F/A-18E 12 kalir
    son = masa.evaluate(SON_RAPOR_JS)
    rapor.locator(S['rapor_uygula']).click()

    def uygulandi_mi():
        atla = masa.locator(S['canlandirma_atla'])
        if atla.count() and atla.first.is_visible():
            atla.first.click()
        x = masa.evaluate(SON_RAPOR_JS)
        return bool(x and x['id'] == son['id'] and x['applied'])

    ortak.bekle(masa, uygulandi_mi, ms=30000, ne='rapor uygulandı / report applied')
    o.olc('uygulama', (time.perf_counter() - t0) * 1000)
    kalan = masa.evaluate(HAVA_JS, ['Görev Grubu', gemi['id']])
    if kalan != {jet['id']: JET, heli['id']: HELI - dusen - giden}:
        raise SenaryoHatasi(f'uygulamadan sonra hava grubu / air wing after applying: {kalan} (düşen {dusen}, gemiyle {giden})')

    r = denetim.gizli_tara(dk, delege, (ad('hava_grubu_tablosu'), ad('hava_grubu_tablosu', 'en'), ad('gemiyle_giden'), ad('gemiyle_giden', 'en')))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'hava grubu raporu delegede / air wing report reached the delegate: {r}')

    # 9. Hazir katalogdaki gemi: Nimitz sinifi katalog penceresinden eklenir, yeni bir ikona verilir. "Onerilen hava grubunu
    # ekle" katalogun onerdigi turleri (komitede yoksa katalogdan ekleyerek) gemiye yukler
    rapor.get_by_role('button', name=ad_kalip('kapat')).last.click()
    rapor.wait_for(state='detached')
    rec = masa.evaluate(KATALOG_GEMI_JS, KATALOG_GEMI)
    if not rec or not rec['suggestedWing'] or not rec['airWingMax']:
        raise SenaryoHatasi(f'katalogda önerilen hava grubu yok / no suggested air wing in the catalog: {rec}')
    if any(c not in ('fighter', 'helicopter', 'drone') for c in rec['kategori'].values()):
        raise SenaryoHatasi(f'önerilen hava grubunda gemiye binemeyen tür / non-embarkable type in the suggestion: {rec["kategori"]}')
    masa.locator(sec('sekme', ad='war')).click()
    bolum = masa.locator(sec('savas_bolum', ad='catalog'))
    bolum.wait_for()
    if bolum.get_attribute('open') is None:
        bolum.locator('summary').click()
    masa.locator(S['katalog_ac']).click()
    pen = masa.locator(S['katalog_pencere'])
    pen.locator(S['katalog_satir']).first.wait_for(timeout=10000)
    pen.locator(S['katalog_kategori']).select_option('carrier')
    pen.locator(S['katalog_ara']).fill('Nimitz')
    satir = pen.locator(f'{S["katalog_satir"]}[data-id="{KATALOG_GEMI}"]')
    satir.wait_for()
    # arama gecikmeli suzer: Nimitz satiri suzgecten once de listede; liste suzulmeden tiklanirsa yeniden cizim
    # pencereyi kucultur ve "ekle" dugmesi tik sirasinda yer degistirir (s20'deki Firefox kopmasiyla ayni yaris)
    ortak.bekle(masa, lambda: all('Nimitz' in a for a in pen.locator(S['katalog_ad']).all_inner_texts()), ne='Nimitz süzgeci / Nimitz filter')
    satir.locator(S['katalog_sec']).check()
    pen.locator(S['katalog_ekle']).click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: any(u['catalogId'] == KATALOG_GEMI for u in masa.evaluate(BAGLI_JS)), ne='katalog gemisi eklendi / catalog carrier added')
    kgemi = [u for u in masa.evaluate(BAGLI_JS) if u['catalogId'] == KATALOG_GEMI][0]
    if tur_bul(masa, kgemi['id'])['airWingMax'] != rec['airWingMax']:
        raise SenaryoHatasi(f'katalog gemisinin kapasitesi / catalog carrier capacity: {tur_bul(masa, kgemi["id"])} != {rec["airWingMax"]}')
    o.hazirla('islemler', {'islemler': [
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': a['layerId'], 'factionId': a['factionId'], 'title': 'Nimitz Grubu',
                                         'geometry': {'type': 'Point', 'coordinates': [34.6, 33.0]},
                                         'forces': [{'typeId': kgemi['id'], 'count': 1}]}},
    ]})
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, 'Nimitz Grubu') is not None, ne='Nimitz grubu / Nimitz group')
    masa.locator(sec('sekme', ad='layers')).click()
    masa.locator(S['oge_satiri'] + '[title$=": Nimitz Grubu"]').click()
    oneri = masa.locator(sec('hava_grubu_oneri', gemi=kgemi['id']))
    oneri.wait_for(timeout=10000)
    if ad('onerilen_hava_grubu') not in oneri.inner_text() and ad('onerilen_hava_grubu', 'en') not in oneri.inner_text():
        raise SenaryoHatasi(f'öneri düğmesinin adı / suggestion button label: {oneri.inner_text()}')
    once = {u['catalogId'] for u in masa.evaluate(BAGLI_JS)}
    oneri.click()
    beklenen = {w['catalogId']: w['count'] for w in rec['suggestedWing']}

    def yuklendi_mi():
        hava = masa.evaluate(HAVA_JS, ['Nimitz Grubu', kgemi['id']]) or {}
        kat = {u['id']: u['catalogId'] for u in masa.evaluate(BAGLI_JS)}
        return {kat.get(t): n for t, n in hava.items()} == beklenen

    ortak.bekle(masa, yuklendi_mi, ms=15000, ne='önerilen hava grubu yüklendi / suggested air wing loaded')
    bagli = masa.evaluate(BAGLI_JS)
    for cid, kat in rec['kategori'].items():
        u = [x for x in bagli if x['catalogId'] == cid]
        if not u or u[0]['category'] != kat:
            raise SenaryoHatasi(f'önerilen tür komitede / suggested type in the committee: {cid} {u}')
    eklenen = {u['catalogId'] for u in bagli} - once
    if not eklenen <= set(beklenen):
        raise SenaryoHatasi(f'öneri dışında tür eklendi / types outside the suggestion added: {eklenen}')
    toplam = sum(beklenen.values())
    yuk = masa.locator(S['hava_grubu_yuk'])
    ortak.bekle(masa, lambda: yuk.inner_text().strip() == f'{toplam}/{rec["airWingMax"]}', ne='katalog gemisinin göstergesi / catalog carrier indicator')
    o.olc('onerilen_tur', len(beklenen), birim='')

    # 10. Klavye (duzeltme U-5, U-6): "Katalogdan sec" seçicide seçenek degil, ayri dugme. Sayi degisip Tab ile cikinca odak
    # turun sil dugmesinde kalir; sil dugmesinde Enter turu cikarir ve odak bir sonraki turun sil dugmesine gecer
    ekle = masa.locator(sec('hava_grubu_ekle', gemi=kgemi['id']))
    if ekle.locator('option[value="__katalog"]').count():
        raise SenaryoHatasi('"Katalogdan seç" hâlâ seçicide / "Pick from the catalog" is still an option')
    masa.locator(sec('hava_grubu_katalog', gemi=kgemi['id'])).wait_for()
    sira = masa.evaluate(SIRA_JS, ['Nimitz Grubu', kgemi['id']])
    ilk, ikinci = sira[0], sira[1]
    odak = "() => (document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.field || '' : '')"
    kutu = masa.locator(sec('hava_grubu_sayi', gemi=kgemi['id'], tur=ilk['typeId']))
    sayi_yaz(masa, kutu, ilk['count'] - 1)
    ortak.bekle(masa, lambda: (masa.evaluate(HAVA_JS, ['Nimitz Grubu', kgemi['id']]) or {}).get(ilk['typeId']) == ilk['count'] - 1, ne='sayı değişti / count changed')
    sil_alani = f'forces.wing.{kgemi["id"]}.{ilk["typeId"]}.remove'
    ortak.bekle(masa, lambda: masa.evaluate(odak) == sil_alani, ne='Tab sonrası odak sil düğmesinde / focus on the remove button after Tab')
    masa.keyboard.press('Enter')
    ortak.bekle(masa, lambda: ilk['typeId'] not in (masa.evaluate(HAVA_JS, ['Nimitz Grubu', kgemi['id']]) or {}), ne='tür çıktı / type removed')
    sonraki = f'forces.wing.{kgemi["id"]}.{ikinci["typeId"]}.remove'
    ortak.bekle(masa, lambda: masa.evaluate(odak) == sonraki, ne='odak sonraki türün sil düğmesinde / focus on the next remove button')


SENARYO = dict(ad='s22', baslik=('Uçak gemisinin hava grubu', 'Carrier air wing'), kos=kos)
