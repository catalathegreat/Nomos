# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s33: ulke durumu (eski adi hukumet karti) ve
# ekonomik tesisler (SPEC-v35, SPEC-v37 1, 3). Uc sekme: masa, Botsvana delegasyonu, rakip delege. Olcut:
#  - masa ulke panelinden ulke durumunu olusturur (Hizli baslangic), "Tüm veriler"den Ekonomi sekmesinde kasayi kalemle yazar (SPEC-v39
#    Asama 4: sayi kutusu acik durmaz, kaleme basinca acilir; Esc vazgecer, Enter yazar, deger okunur hale doner) ve Toplum
#    sekmesinde istikrar derecesini secer; depo dogru degeri tutar
#  - masa bir maden tesisi koyar (aylik 3.000.000 gelir); tesis panelinde ekonomi bolumu cikar
#  - SPEC-v36 5: kart oyun tarihiyle dogar (islenmis gun o gun); oyun tarihi bir takvim ayi ilerleyince sunucu kasayi ayni islemde
#    kendiliginden isler, kasa tam aylik gelir kadar artar (elle "Gelir ve giderleri isle" yalniz "..." menusunde yedek, tiklanmaz)
#  - SPEC-v37 1.1: kart gorunurluk ayari olmadan herkese acik; ekonomi bolumu gizli: delegasyon kasayi ve tesis gelirini gorur, rakip
#    delege gormez (depoda ve pencerede)
#  - SPEC-v37 3: rakibin penceresi ilk acilista Durum ekrani (sekme seridi yok, kadranlar var, adimlayici yok); 375 px'te yatay tasmaz
import denetim
import ortak
from ortak import SenaryoHatasi

SIFRE = 'Duman-33-Deneme'
ULKE = 'BWA'
PENCERE = '#modal-root .modal.gov-modal'
ALAN = '[data-field="{}"]'
GOV_JS = "(id) => { const g = window.zorbyStore.raw.govs && window.zorbyStore.raw.govs[id]; return g ? JSON.parse(JSON.stringify(g)) : null; }"
SEC_JS = "(id) => window.zorbyStore.select({ kind: 'country', id })"
OGE_JS = "(id) => { const it = window.zorbyStore.view().itemsById.get(id); return it ? JSON.parse(JSON.stringify(it)) : null; }"
TARIH_JS = "() => (window.zorbyStore.raw.session && window.zorbyStore.raw.session.settings && window.zorbyStore.raw.session.settings.gameDate) || null"


def kur(o):
    t1, t2, _, kat = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Botsvana Heyeti 33', 'color': '#2563eb', 'account': {'username': 'botsvana33', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Rakip Heyet 33', 'color': '#7c2d12', 'account': {'username': 'rakip33', 'password': SIFRE}, 'faction': {}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '1974-12-31'}}},
        {'kind': 'layer:create', 'layer': {'name': 'Ekonomi 33', 'visibility': {'mode': 'public'}}},
    ]})
    return t1['profile']['id'], t2['profile']['id'], kat['layer']['id']


def kart(sayfa):
    return sayfa.evaluate(GOV_JS, ULKE)


def kos(o):
    o.ek_sifreler.append(SIFRE)
    bp, _rp, katman = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(masa, 'kriz_masasi')

    # 1. kart olustur, pencerede kasa ve istikrar
    masa.evaluate(SEC_JS, ULKE)
    # "Ulke durumunu olustur" pencereyi Durum ekraninin hazir profilleriyle acar (SPEC-v38 kisim 2.2); "Boş başla" Tüm veriler'in
    # Ekonomi sekmesine gider, kart ilk doldurulan alanla dogar. Sekmeler "Tüm veriler" baglantilarinda (gov.tab.<sekme>)
    masa.locator('#inspector ' + ALAN.format('gov.create')).click()
    pen = masa.locator(PENCERE)
    pen.wait_for()
    pen.locator(ALAN.format('gov.profile.middle')).wait_for()
    pen.locator(ALAN.format('gov.blank')).click()
    kalem = pen.locator(ALAN.format('gov.edit.econ.budget'))
    kalem.wait_for()
    if pen.locator('input[inputmode="decimal"]:visible').count():
        raise SenaryoHatasi('sayı kutusu kaleme basmadan açık / a number box is open before the pencil is pressed')
    kutu = pen.locator(ALAN.format('gov.econ.budget'))
    kalem.click()
    kutu.fill('5')
    kutu.press('Escape')
    kutu.wait_for(state='detached')
    if kart(masa) is not None:
        raise SenaryoHatasi('Esc vazgeçmedi: kart doğdu / Escape did not cancel: the sheet was created')
    kalem.click()
    kutu.fill('12.000.000')
    kutu.press('Enter')
    kutu.wait_for(state='detached')
    ortak.bekle(masa, lambda: ((kart(masa) or {}).get('econ') or {}).get('budget') == 12000000, ne='kart oluştu, kasa yazıldı (binlik ayırıcıyla) / sheet created, treasury written (with thousands separators)')
    okunan = pen.locator(ALAN.format('gov.val.econ.budget'))
    ortak.bekle(masa, lambda: '12' in (okunan.text_content() or ''), ne='kasa okunur değer olarak yazıyor / the treasury reads as a value')
    # disari tiklama da yazar: artiya basmak once kutuyu yazar, sonra bir adim ekler (tik kaybolmaz)
    kalem.click()
    kutu.fill('10')
    pen.locator(ALAN.format('gov.step.econ.budget.up')).click()
    ortak.bekle(masa, lambda: ((kart(masa) or {}).get('econ') or {}).get('budget') == 10500000, ne='dışarı tıklama yazdı ve artı işledi / leaving the box wrote it and plus stepped')
    kalem.click()
    kutu.fill('12.000.000')
    kutu.press('Enter')
    ortak.bekle(masa, lambda: ((kart(masa) or {}).get('econ') or {}).get('budget') == 12000000, ne='kasa yeniden 12 milyon / treasury back to 12 million')
    pen.locator(ALAN.format('gov.tab.welfare')).click()
    pen.locator(ALAN.format('gov.welfare.stability.high')).click()
    ortak.bekle(masa, lambda: ((kart(masa) or {}).get('welfare') or {}).get('stability') == 'high', ne='istikrar yazıldı / stability written')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')

    # 2. maden tesisi (herkese acik ikon); tesis panelinde ekonomi bolumu
    sonuc = o.hazirla('islemler', {'islemler': [
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': 'Orapa Madeni 33', 'icon': {'key': 'zm:mine_site'},
                                         'geometry': {'type': 'Point', 'coordinates': [25.4, -21.3]},
                                         'visibility': {'mode': 'public'},
                                         'economy': {'kind': 'mine', 'owner': ULKE, 'income': 3000000}}},
    ]})
    maden = sonuc[0]['item']['id']
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, maden) is not None, ne='tesis masada / facility at the desk')
    masa.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", maden)
    masa.locator('#inspector ' + ALAN.format('economy.card')).wait_for()

    # 3. SPEC-v36 5: kart oyun tarihiyle dogdu; tarih bir takvim ayi ilerleyince kasa kendiliginden islenir (tiklama yok)
    if (kart(masa) or {}).get('settledThrough') != '1974-12-31':
        raise SenaryoHatasi(f'kart oyun tarihiyle başlamadı / the sheet did not start with the game date: {(kart(masa) or {}).get("settledThrough")}')
    if ((kart(masa) or {}).get('econ') or {}).get('budget') != 12000000:
        raise SenaryoHatasi('kart doğarken kasa değişti / the treasury changed when the sheet was created')
    masa.evaluate(SEC_JS, ULKE)
    masa.locator('#inspector ' + ALAN.format('gov.open')).wait_for()
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': '1975-01-31'}}}]})
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '1975-01-31', ne='oyun tarihi ilerledi / game date advanced')
    ortak.bekle(masa, lambda: ((kart(masa) or {}).get('econ') or {}).get('budget') == 15000000, ne='kasa tarihle kendiliğinden tam aylık gelir kadar arttı / treasury grew by one month of income with the date')
    k = kart(masa)
    if k.get('settledThrough') != '1975-01-31' or not k.get('ledger'):
        raise SenaryoHatasi(f'işlenmiş gün ya da kasa hareketi eksik / settled day or ledger missing: {k.get("settledThrough")} {k.get("ledger")}')

    # 4. SPEC-v37 1.1: kart zaten herkese acik; ekonomi gizli, delegasyon Botsvana heyeti
    o.hazirla('islemler', {'islemler': [{'kind': 'gov:update', 'id': ULKE, 'patch': {
        'secret': ['econ'], 'delegation': {'profiles': [bp], 'groups': []}}}]})
    _, dost, _ = o.baglam('dost', kip='delege')
    o.giris_ham(dost, 'botsvana33', SIFRE)
    _, rakip, _ = o.baglam('rakip', kip='delege')
    o.giris_ham(rakip, 'rakip33', SIFRE)
    ortak.bekle(dost, lambda: ((kart(dost) or {}).get('econ') or {}).get('budget') == 15000000, ne='delegasyon kasayı görür / the delegation sees the treasury')
    ortak.bekle(rakip, lambda: kart(rakip) is not None, ne='rakip kartı görür / the rival sees the sheet')
    if 'econ' in kart(rakip) or 'ledger' in kart(rakip):
        raise SenaryoHatasi('rakip delegeye gizli ekonomi gitti / hidden economy reached the rival delegate')
    if ((kart(rakip) or {}).get('welfare') or {}).get('stability') != 'high':
        raise SenaryoHatasi('rakip açık bölümü görmüyor / the rival does not see the open section')
    ma_dost = dost.evaluate(OGE_JS, maden)
    ma_rakip = rakip.evaluate(OGE_JS, maden)
    if not ma_dost or not ma_rakip:
        raise SenaryoHatasi('herkese açık tesis delegede yok / the public facility is missing for a delegate')
    if 'income' in str(ma_rakip) or '3000000' in str(ma_rakip):
        raise SenaryoHatasi('rakip delegeye tesis geliri gitti / facility income reached the rival delegate')
    if '3000000' not in str(ma_dost):
        raise SenaryoHatasi('delegasyon tesis gelirini görmüyor / the delegation does not see the facility income')

    # 5. rakip delege: panel ve pencere; ilk ekran Durum; gizli bolum ve sekme yok; 375 px tasma yok
    rakip.set_viewport_size({'width': 375, 'height': 812})
    rakip.evaluate(SEC_JS, ULKE)
    rakip.locator('#inspector ' + ALAN.format('gov.open')).click()
    pr = rakip.locator(PENCERE)
    pr.wait_for()
    pr.locator('[data-stat="stability"]').wait_for()
    if pr.locator('[role="tab"]:visible').count():
        raise SenaryoHatasi('ilk ekran Durum değil: sekme şeridi görünüyor / the first screen is not Status: the tab strip is visible')
    if pr.locator(ALAN.format('gov.tab.econ')).count() or pr.locator(ALAN.format('gov.econ.budget')).count() or pr.locator('[data-stat="budget"]').count():
        raise SenaryoHatasi('rakip delegenin penceresinde gizli ekonomi / hidden economy in the rival window')
    if pr.locator('input:not([disabled]):not([readonly]), select:not([disabled]), .gov-step').count():
        raise SenaryoHatasi('rakip delegenin penceresi düzenlenebilir / the rival window is editable')
    if denetim.yatay_tasma(rakip) > 0:
        raise SenaryoHatasi('375 px ülke durumu penceresi yatay taşıyor / the country status window overflows at 375 px')


SENARYO = dict(ad='s33', baslik=('Ülke durumu ve ekonomik tesisler', 'Country status and economic facilities'), kos=kos)
