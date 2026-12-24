# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s21: kamikaze IHA (SPEC-v21 1).
# Puanlar soyut 0-100 oyun degeridir. Kriz Masasi Savas sekmesinde "Kategoriden baslat" ile kamikaze IHA turu olusturur,
# A Ordusuna 12 muhimmat verir, "Uzaktan vur" penceresinde A Ordusu ile B Ordusunu vurur. Olcut: rapor 5 sn icinde acilir,
# saldiri adi cipi "Kamikaze saldırısı", ozet "kamikaze saldırısı yaptı" der, kamikaze tablosu (gonderilen 12) gorunur;
# sonuc uygulaninca harcanan muhimmat A Ordusundan duser. Ikinci yari (SPEC-v21 2): Kriz Masasi ucak gemisi turu olusturur,
# A Ordusuna bir gemi verir ve B Ordusunu yeniden uzaktan vurur. Olcut: saldiri adi "Uçak gemisi hava saldırısı", ozet
# "uçak gemisi hava saldırısı yaptı", hava grubu tablosunda bir satir (12 ucak); uygulaninca gemi A Ordusunda kalir (hava
# grubunun kaybi soyuttur). Kabine A delegesinin cercevelerinde iki raporun ayrintisi da yok. Duzeltme U-1: iki tablo 375 px
# genislikte kart olarak cizilir; hicbir hucre pencere disinda kalmaz, bolum ve belge yana kaymaz.
import re
import time

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, ad_kalip, sec

TURLER_JS = "() => (window.zorbyStore.raw.unitTypes || []).map((u) => ({ id: u.id, category: u.category }))"
OGE_JS = """(baslik) => { const it = (window.zorbyStore.raw.items || []).find((i) => i.title === baslik);
  return it ? { id: it.id, forces: (it.forces || []).map((f) => ({ typeId: f.typeId, count: f.count })) } : null; }"""
SAYI_JS = """([baslik, tur]) => { const it = (window.zorbyStore.raw.items || []).find((i) => i.title === baslik);
  const f = it && (it.forces || []).find((x) => x.typeId === tur); return f ? f.count : 0; }"""
MUHIMMAT = 12
HAVA_GRUBU = 12  # komuta 50: 6 + 0,12 x 50 (shared/combat-tables.js CARRIER_WING)
# Dar ekran olcutu (duzeltme U-1): tablonun her hucresi pencerede, bolum ve belge yana kaymaz, sayi hucresi etiketli
DAR_JS = """(sec) => { const t = document.querySelector(sec); if (!t) return 'tablo yok / no table';
  const w = window.innerWidth; const bolum = t.closest('section');
  const disari = [...t.querySelectorAll('td')].filter((td) => { const r = td.getBoundingClientRect();
    return r.width > 0 && (r.left < -1 || r.right > w + 1); }).length;
  if (disari) return `pencere dışında ${disari} hücre / ${disari} cells off screen`;
  if (bolum && bolum.scrollWidth > bolum.clientWidth + 1) return `bölüm yana kayıyor / section scrolls ${bolum.scrollWidth}>${bolum.clientWidth}`;
  if (document.documentElement.scrollWidth > w + 1) return `belge yatay taşıyor / page overflows ${document.documentElement.scrollWidth}`;
  // Firefox hesaplanmis degerde attr() bicimini birakir, Chromium ve WebKit metni verir: etiket ozniteligi dolu ve ::before acik olmali
  const etiketsiz = [...t.querySelectorAll('td.num')].filter((td) => { const c = getComputedStyle(td, '::before').content || '';
    return !td.dataset.label || c === 'none' || c === 'normal' || c === ''; }).length;
  return etiketsiz ? `etiketsiz ${etiketsiz} / ${etiketsiz} unlabelled` : null; }"""
SON_RAPOR_JS = """() => { const b = window.zorbyStore.raw.battles || []; const x = b[b.length - 1];
  return x ? { id: x.id, applied: !!x.applied, attack: x.attack || null } : null; }"""


def birlik_sec(kolon, baslik, tip):
    satir = kolon.locator(S['catisma_oge']).filter(has=kolon.page.locator(S['catisma_oge_adi'], has_text=re.compile(f'^{re.escape(baslik)}$')))
    satir.first.locator(f'input[type={tip}]').check()


def bildirimleri_kapat(p):
    # Hazirlik isleminin bildirimi pencerenin dugmesinin ustune binebilir (s20 ile ayni)
    for x in p.locator(S['bildirim_kapat']).all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001 bildirim kendiliginden kapandi
            pass


def tur_olustur(masa, kategori):
    ilk = masa.evaluate(TURLER_JS)
    masa.locator(S['kategoriden_baslat']).select_option(kategori)
    ortak.bekle(masa, lambda: len(masa.evaluate(TURLER_JS)) == len(ilk) + 1, ne=f'{kategori} türü eklendi / type added')
    tur = [u for u in masa.evaluate(TURLER_JS) if u['id'] not in {x['id'] for x in ilk}][0]
    if tur['category'] != kategori:
        raise SenaryoHatasi(f'yeni türün kategorisi / category of the new type: {tur}')
    return tur


def uzaktan_vur(o, masa, olcu):
    masa.get_by_role('button', name=ad_kalip('uzaktan_vur')).first.click()
    p = masa.locator(S['pencere'])
    kolonlar = p.locator(S['catisma_kolon'])
    kolonlar.first.wait_for()
    birlik_sec(kolonlar.nth(0), 'A Ordusu', 'checkbox')
    birlik_sec(kolonlar.nth(1), 'B Ordusu', 'radio')
    dugme = p.get_by_role('button', name=ad('simule_et'), exact=True)
    ortak.bekle(masa, lambda: dugme.is_enabled(), ne='simüle et açık / simulate enabled')
    bildirimleri_kapat(masa)
    t0 = time.perf_counter()
    dugme.click()
    rapor = masa.locator(S['rapor_penceresi'])
    rapor.wait_for(timeout=15000)
    o.olc(olcu, (time.perf_counter() - t0) * 1000, hedef=5000)
    return rapor, t0


def dar_ekran(masa, tablo, ne):
    # 375 px telefon genisligi: tablo kart olur; olcut saglaninca masaustu boyutuna donulur
    masa.set_viewport_size({'width': 375, 'height': 812})
    durum = {'son': None}

    def sigdi_mi():
        durum['son'] = masa.evaluate(DAR_JS, tablo)
        return durum['son'] is None

    try:
        ortak.bekle(masa, sigdi_mi, ne=f'{ne} 375 px')
    except Exception as e:  # noqa: BLE001 aciklamali hata
        raise SenaryoHatasi(f'{ne} 375 px: {durum["son"]}') from e
    finally:
        masa.set_viewport_size({'width': 1280, 'height': 860})


def ucak_gemisi(o, masa):
    # Kamikaze raporunun penceresi (uygulandi) acik kalir, canlandirma bitince yeniden acilabilir: pencere 1,5 sn boyunca
    # gorunmeyene dek kapatilir, yeni rapor tek pencere olsun
    eski = masa.locator(S['rapor_penceresi'])
    durum = {'bos': None}

    def kapandi_mi():
        atla = masa.locator(S['canlandirma_atla'])
        if atla.count() and atla.first.is_visible():
            atla.first.click()
        if eski.count():
            durum['bos'] = None
            try:
                eski.first.get_by_role('button', name=ad_kalip('kapat')).last.click(timeout=2000)
            except Exception:  # noqa: BLE001 pencere bu arada kendiliginden kapandi
                pass
            return False
        if durum['bos'] is None:
            durum['bos'] = time.perf_counter()
        return time.perf_counter() - durum['bos'] >= 1.5

    ortak.bekle(masa, kapandi_mi, ms=20000, ne='kamikaze raporu kapandı / kamikaze report closed')
    # 6. Ucak gemisi turu sifirdan olusturulur, A Ordusuna bir gemi verilir (hazirlik islemi)
    gemi = tur_olustur(masa, 'carrier')
    oge = masa.evaluate(OGE_JS, 'A Ordusu')
    o.hazirla('islemler', {'islemler': [{'kind': 'item:update', 'id': oge['id'],
                                         'patch': {'forces': oge['forces'] + [{'typeId': gemi['id'], 'count': 1}]}}]})
    ortak.bekle(masa, lambda: masa.evaluate(SAYI_JS, ['A Ordusu', gemi['id']]) == 1, ne='gemi ikonda / carrier on the icon')

    # 7. Uzaktan vur: hava grubu saldirir
    rapor, t0 = uzaktan_vur(o, masa, 'ucakgemisi_raporu')
    cip = rapor.locator(S['rapor_turu']).inner_text().strip()
    if not ad_kalip('ucakgemisi_saldirisi').match(cip):
        raise SenaryoHatasi(f'saldırı adı / attack name: {cip}')
    ozet = rapor.locator(S['rapor_ozet']).first.inner_text()
    if ad('ucakgemisi_ozeti') not in ozet and ad('ucakgemisi_ozeti', 'en') not in ozet:
        raise SenaryoHatasi(f'özet / summary: {ozet}')
    satir = rapor.locator(S['rapor_ucakgemisi_satir'])
    if satir.count() != 1:
        raise SenaryoHatasi(f'hava grubu tablosu satırı / air wing table rows: {satir.count()}')
    hucre = satir.first.locator('td')
    if hucre.nth(1).inner_text().strip() != str(HAVA_GRUBU):
        raise SenaryoHatasi(f'hava grubu / air wing: {hucre.nth(1).inner_text()}')
    dar_ekran(masa, 'section.rep-carrier table', 'hava grubu tablosu / air wing table')

    # 8. Uygulama: rapor uygulanir, gemi ikonda kalir
    son = masa.evaluate(SON_RAPOR_JS)
    rapor.locator(S['rapor_uygula']).click()

    def uygulandi_mi():
        atla = masa.locator(S['canlandirma_atla'])
        if atla.count() and atla.first.is_visible():
            atla.first.click()
        x = masa.evaluate(SON_RAPOR_JS)
        return bool(x and x['id'] == son['id'] and x['applied'])

    ortak.bekle(masa, uygulandi_mi, ms=30000, ne='uçak gemisi raporu uygulandı / carrier report applied')
    o.olc('ucakgemisi_uygulama', (time.perf_counter() - t0) * 1000)
    if masa.evaluate(SAYI_JS, ['A Ordusu', gemi['id']]) != 1:
        raise SenaryoHatasi('gemi uygulamadan sonra ikonda değil / the carrier left the icon after applying')


def kos(o):
    _, masa, _ = o.baglam('masa', boyut=(1280, 860))
    o.giris(masa, 'kriz_masasi')
    _, delege, dk = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')

    # 1. kamikaze IHA turu sifirdan olusturulur (Kategoriden baslat)
    masa.locator(sec('sekme', ad='war')).click()
    bolum = masa.locator(sec('savas_bolum', ad='catalog'))
    bolum.wait_for()
    if bolum.get_attribute('open') is None:
        bolum.locator('summary').click()
    ilk = masa.evaluate(TURLER_JS)
    masa.locator(S['kategoriden_baslat']).select_option('loitering_munition')
    ortak.bekle(masa, lambda: len(masa.evaluate(TURLER_JS)) == len(ilk) + 1, ne='kamikaze türü eklendi / kamikaze type added')
    tur = [u for u in masa.evaluate(TURLER_JS) if u['id'] not in {x['id'] for x in ilk}][0]
    if tur['category'] != 'loitering_munition':
        raise SenaryoHatasi(f'yeni türün kategorisi / category of the new type: {tur}')

    # 2. A Ordusuna muhimmat (hazirlik islemi; arayuz yolu s13 ve s20'de sinaniyor)
    oge = masa.evaluate(OGE_JS, 'A Ordusu')
    o.hazirla('islemler', {'islemler': [{'kind': 'item:update', 'id': oge['id'],
                                         'patch': {'forces': oge['forces'] + [{'typeId': tur['id'], 'count': MUHIMMAT}]}}]})
    ortak.bekle(masa, lambda: masa.evaluate(SAYI_JS, ['A Ordusu', tur['id']]) == MUHIMMAT, ne='muhimmat ikonda / munitions on the icon')

    # 3. Uzaktan vur: A Ordusu -> B Ordusu
    masa.get_by_role('button', name=ad_kalip('uzaktan_vur')).first.click()
    p = masa.locator(S['pencere'])
    kolonlar = p.locator(S['catisma_kolon'])
    kolonlar.first.wait_for()
    birlik_sec(kolonlar.nth(0), 'A Ordusu', 'checkbox')
    birlik_sec(kolonlar.nth(1), 'B Ordusu', 'radio')
    dugme = p.get_by_role('button', name=ad('simule_et'), exact=True)
    ortak.bekle(masa, lambda: dugme.is_enabled(), ne='simüle et açık / simulate enabled')
    bildirimleri_kapat(masa)
    t0 = time.perf_counter()
    dugme.click()
    rapor = masa.locator(S['rapor_penceresi'])
    rapor.wait_for(timeout=15000)
    o.olc('kamikaze_raporu', (time.perf_counter() - t0) * 1000, hedef=5000)

    # 4. Rapor: saldiri adi, ozet, kamikaze tablosu
    cip = rapor.locator(S['rapor_turu']).inner_text().strip()
    if not ad_kalip('kamikaze_saldirisi').match(cip):
        raise SenaryoHatasi(f'saldırı adı / attack name: {cip}')
    ozet = rapor.locator(S['rapor_ozet']).first.inner_text()
    if ad('kamikaze_ozeti') not in ozet and ad('kamikaze_ozeti', 'en') not in ozet:
        raise SenaryoHatasi(f'özet / summary: {ozet}')
    satir = rapor.locator(S['rapor_kamikaze_satir'])
    if satir.count() != 1:
        raise SenaryoHatasi(f'kamikaze tablosu satırı / kamikaze table rows: {satir.count()}')
    hucre = satir.first.locator('td')
    if hucre.nth(1).inner_text().strip() != str(MUHIMMAT):
        raise SenaryoHatasi(f'gönderilen / sent: {hucre.nth(1).inner_text()}')
    dar_ekran(masa, 'section.rep-kamikaze table', 'kamikaze tablosu / kamikaze table')

    # 5. Uygulama: harcanan muhimmat ikondan duser
    rapor.locator(S['rapor_uygula']).click()

    def bitti_mi():
        atla = masa.locator(S['canlandirma_atla'])
        if atla.count() and atla.first.is_visible():
            atla.first.click()
        return masa.evaluate(SAYI_JS, ['A Ordusu', tur['id']]) == 0

    ortak.bekle(masa, bitti_mi, ms=30000, ne='muhimmat harcandı / munitions spent')
    o.olc('uygulama', (time.perf_counter() - t0) * 1000)

    ucak_gemisi(o, masa)

    r = denetim.gizli_tara(dk, delege, (ad('kamikaze_ozeti'), ad('kamikaze_ozeti', 'en'), ad('kamikaze_ihasi') + ':',
                                        ad('ucakgemisi_ozeti'), ad('ucakgemisi_ozeti', 'en'), ad('ucakgemisi_saldirisi') + ':'))
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'kamikaze raporu delegede / kamikaze report reached the delegate: {r}')


SENARYO = dict(ad='s21', baslik=('Kamikaze İHA ve uçak gemisi', 'Kamikaze drone and aircraft carrier'), kos=kos)
