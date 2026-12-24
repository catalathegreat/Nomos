# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s54: gercekci savas (SPEC-v46 Y10, O8, O9, SA-17...21).
# Demo komitede masa, bir delege ve 375 px telefonda masa (Ingilizce). Butun sayilar oyun verisidir. Olcut:
#  - ayar kapaliyken (eski komite) vurus penceresi karsi atesten soz etmez; Savas sekmesindeki anahtar tek dokunusla acar, "?" ne degistigini soyler
#  - acikken pencere "Karşı ateş bekleniyor" der, rapor vuranin kaybini yazar
#  - dusman olmayan taraflarda "Düşman yap" iliskiyi pencereden cikmadan degistirir (SPEC-v49 P-10)
#  - catismaya ozel saat ve hava raporda kalir, komiteninki degismez; "Yeniden simüle et" secimi korur
#  - raporun basinda en cok uc neden; "yaklaşık n gün sürdü"; uygulaninca "Tarihi n gün ilerlet" bir kez ilerletir
#  - sonuc hemen yazilir, ikonlar animasyon bitene dek eski halinde durur, "Atla" hemen gosterir (O17); animasyon surerken geri alinir
#  - kazanan karsi ulkenin ilindeyse rapor il aktar penceresini hazir aliciyla acar, kendiliginden bir sey degismez (Y4)
#  - masanin kendi isi Gelişmeler rozetini artirmaz; tarafsiz ciftler kapali katta; tarihi ilerlet penceresinde hizli gun dugmeleri (O19)
#  - birlik kartinda puanin yanindaki "?" ne ise yaradigini soyler; delegeye hicbiri gitmez
import re

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

SIFRE = 'Duman-54-Deneme'
ALAN = '[data-field="{}"]'
OP_JS = "([k, p]) => import('/js/api.js').then((m) => m.op(k, p))"
AC_JS = "([a, b]) => { import('/js/battle.js').then((m) => m.openBattleDialog({ sideA: [a], sideB: [b] })); }"
VUR_JS = "([a, b]) => { import('/js/battle.js').then((m) => m.openStrikeDialog({ shooterIds: [a], targetId: b })); }"
DENGE_JS = "(k) => (window.zorbyStore.raw.balance || {})[k] || 0"
# Ekrana yazilan hal ile haritada cizilen hal ayri mi (animasyon surerken eski hal cizilir)
TUTUK_JS = "(id) => { const s = window.zorbyStore; return JSON.stringify(s.rawItem(id)) !== JSON.stringify(s.view().itemsById.get(id)); }"
AYAR_JS = "() => window.zorbyStore.raw.session.settings || {}"


def kur(o):
    t1, t2, kat, *tur = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Kuzey 54', 'color': '#2563eb', 'account': {'username': 'kuzey54', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Güney 54', 'color': '#7c2d12', 'account': {'username': 'guney54', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Cephe 54', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 54', 'category': 'infantry'}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Tank 54', 'category': 'tank'}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Obüs 54', 'category': 'artillery'}},
    ]})
    fa, fb, kat = t1['faction']['id'], t2['faction']['id'], kat['layer']['id']
    piy, tank, obus = (x['unitType']['id'] for x in tur)

    def birlik(baslik, taraf, lng, forces, ikon='zm:armor'):
        return {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat, 'title': baslik, 'icon': {'key': ikon}, 'factionId': taraf,
                                                'geometry': {'type': 'Point', 'coordinates': [lng, 39.2]}, 'forces': forces}}
    son = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'session:balance', 'patch': {'realWar': 0, 'spotShare': 0}},
        {'kind': 'faction:relation', 'a': fa, 'b': fb, 'relation': 'hostile'},
        {'kind': 'faction:update', 'id': fa, 'patch': {'country': 'SYR'}},
        {'kind': 'faction:update', 'id': fb, 'patch': {'country': 'TUR'}},
        birlik('Kuzey Tümeni', fa, 34.60, [{'typeId': piy, 'count': 20000}], 'zm:infantry'),
        birlik('Güney Tugayı', fb, 34.62, [{'typeId': piy, 'count': 4000}, {'typeId': tank, 'count': 300}]),
        birlik('Kuzey Topçusu', fa, 34.9, [{'typeId': obus, 'count': 120}], 'zm:artillery'),
        birlik('Güney Topçusu', fb, 35.1, [{'typeId': obus, 'count': 120}], 'zm:artillery'),
    ]})
    ids = [x['item']['id'] for x in son[5:]]
    return dict(fa=fa, fb=fb, a=ids[0], b=ids[1], top=ids[2], hedef=ids[3], piy=piy)


def pencere(sayfa):
    p = sayfa.locator('#modal-root .modal.bat-modal')
    p.wait_for()
    return p


def simule(sayfa, p):
    p.locator('.modal-foot .btn.primary').click()
    r = sayfa.locator(S['rapor_penceresi'])
    r.wait_for(timeout=40000)
    return r


def kapat(sayfa, kutu):
    kutu.locator('.modal-head .icon-btn').first.click()
    kutu.wait_for(state='detached')


def hata(kosul, metin):
    if kosul:
        raise SenaryoHatasi(metin)


def sig(sayfa, ne):
    t = denetim.yatay_tasma(sayfa)
    hata(t > 0, f'375 px {ne} yatay taşıyor / overflows at 375 px: {t}')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    k = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(masa, 'kriz_masasi')
    _, rakip, _ = o.baglam('rakip', kip='delege', tema='light')
    o.giris_ham(rakip, 'guney54', SIFRE)

    # 1. eski kural: karsi ates yok
    masa.evaluate(VUR_JS, [k['top'], k['hedef']])
    p = pencere(masa)
    hata('Karşı ateş' in p.inner_text() or 'karşılık veremez' not in p.inner_text(), 'ayar kapalıyken karşı ateş yazıyor / counter-fire shown with the setting off')
    r = simule(masa, p)
    hata('Karşı ateş' in r.inner_text(), 'eski kuralda karşı ateş / counter-fire under the old rule')
    kapat(masa, r)

    # 2. Savas sekmesi: anahtar ve aciklamasi
    masa.locator(sec('sekme', ad='war')).click()
    anahtar = masa.locator(ALAN.format('bal.realWar'))
    if not anahtar.is_visible():
        masa.locator('#panel-war details[data-sec="balance"] > summary').click()
    anahtar.scroll_into_view_if_needed()
    masa.locator(ALAN.format('hint.bal:realWar')).click()
    o.ekran(masa, '1-denge')
    for kod in ('realWar', 'spotShare'):
        kutu = masa.locator(ALAN.format(f'bal.{kod}'))
        kutu.scroll_into_view_if_needed()
        kutu.locator('xpath=..').click()
        ortak.bekle(masa, lambda: masa.evaluate(DENGE_JS, kod) == 1, ne=f'{kod} açıldı / on')

    # 3. yeni kural: pencere ve rapor soyler
    masa.evaluate(VUR_JS, [k['top'], k['hedef']])
    p = pencere(masa)
    ortak.bekle(masa, lambda: 'Karşı ateş bekleniyor: Güney Topçusu' in p.inner_text(), ne='karşı ateş satırı / counter-fire line')
    p.locator('.bat-forecast').scroll_into_view_if_needed()
    o.ekran(masa, '2-vurus-penceresi')
    r = simule(masa, p)
    hata(not re.search(r'Karşı ateş vuran birliklere \d+ kayıp verdirdi', r.inner_text()), 'raporda karşı ateş yok / no counter-fire in the report')
    o.ekran(masa, '3-vurus-raporu')
    kapat(masa, r)

    # 4. SPEC-v49 P-10: dusman olmayan taraflarda tek dugme; pencere ve secim yerinde kalir. Sonra catismaya ozel saat ve hava, nedenler, sure
    masa.evaluate(OP_JS, ['faction:relation', {'a': k['fa'], 'b': k['fb'], 'relation': 'neutral'}])
    masa.evaluate(AC_JS, [k['a'], k['b']])
    p = pencere(masa)
    secili = p.locator('.bat-item input:checked').count()
    p.locator(ALAN.format('bat.hostile')).click()
    ortak.bekle(masa, lambda: p.locator(ALAN.format('bat.hostile')).count() == 0 and p.locator('.modal-foot .btn.primary').is_enabled(), ne='Düşman yap / Make them hostile')
    hata(secili < 2 or p.locator('.bat-item input:checked').count() != secili, 'Düşman yap seçimi bozdu / the selection was lost')
    p.locator(ALAN.format('battle.time')).select_option('night')
    p.locator(ALAN.format('battle.weather')).select_option('rain')
    p.locator('.bat-conditions').scroll_into_view_if_needed()
    o.ekran(masa, '4-catisma-penceresi')
    r = simule(masa, p)
    metin = r.locator('.rep-summary').inner_text()
    hata('Koşullar (yalnız bu çatışma): Gece' not in metin, f'koşul raporda yok / no own conditions: {metin[:300]}')
    n = r.locator('.rep-why li').count()
    hata(not 1 <= n <= 3, f'neden sayısı / number of reasons: {n}')
    hata('yaklaşık 3 gün sürdü' not in metin or r.locator(ALAN.format('rep.advance')).count(), 'süre yok ya da düğme erken / no duration or button too early')
    hata((masa.evaluate(AYAR_JS).get('conditions') or {}).get('time') == 'night', 'komitenin saati değişti / the committee time changed')
    o.ekran(masa, '5-rapor')
    r.get_by_role('button', name='Yeniden simüle et').click()
    ortak.bekle(masa, lambda: 'Koşullar (yalnız bu çatışma): Gece' in r.locator('.rep-summary').inner_text() and r.get_by_role('button', name='Yeniden simüle et').is_enabled(), ms=40000, ne='yeniden simüle koşulu korur / rerun keeps conditions')
    rid = masa.evaluate("() => window.zorbyStore.raw.battles.at(-1).id")
    # O17: sonuc hemen yazilir, ikonlar animasyon bitene dek eski halinde durur (masada ve delegede), Atla hemen gosterir
    oynayan = r.locator(S['rapor_uygula'])
    oynayan.click()
    r.wait_for(state='detached')
    for sayfa, kim in ((masa, 'masa'), (rakip, 'delege')):
        ortak.bekle(sayfa, lambda: sayfa.evaluate(TUTUK_JS, k['b']), ne=f'{kim}: sonuç yazılı, harita eski halinde / saved while the map still shows the old state')
    o.ekran(masa, '6-oynuyor')
    hata(not masa.evaluate("(id) => window.zorbyStore.raw.battles.find((b) => b.id === id).applied", rid), 'sonuç hemen yazılmadı / not saved at once')
    # animasyon surerken geri al beklemez; sonra yeniden uygulanir
    masa.evaluate("() => import('/js/undo.js').then((m) => m.runHistory('undo'))")
    ortak.bekle(masa, lambda: not masa.evaluate("(id) => window.zorbyStore.raw.battles.find((b) => b.id === id).applied", rid) and not rakip.locator('.fx-banner').count(), ne='geri alındı, delegede animasyon durdu / undone and stopped for the delegate')
    masa.evaluate(OP_JS, ['battle:apply', {'id': rid, 'play': True}])
    masa.locator(S['canlandirma_atla']).click()
    ortak.bekle(masa, lambda: not masa.evaluate(TUTUK_JS, k['b']), ne='Atla: harita sonucu gösterir / Skip shows the result')
    r = masa.locator(S['rapor_penceresi'])
    r.wait_for()
    dugme = r.locator(ALAN.format('rep.advance'))
    dugme.wait_for()
    dugme.scroll_into_view_if_needed()
    o.ekran(masa, '6b-uygulandi')
    dugme.click()
    ortak.bekle(masa, lambda: masa.evaluate(AYAR_JS).get('gameDate') == '2026-03-04', ne='tarih 3 gün ilerledi / the date moved 3 days')
    ortak.bekle(masa, lambda: dugme.count() == 0, ne='düğme kalkar / the button goes away')

    # Y4: kazanan Türkiye'nin ilinde: dugme il aktar penceresini hazir il ve aliciyla acar, kendiliginden bir sey degismez
    ver = r.locator(ALAN.format('rep.land'))
    ver.wait_for()
    hata('Ver: Kırşehir → Suriye' not in ver.inner_text(), f'il önerisi / province offer: {ver.inner_text()}')
    ver.scroll_into_view_if_needed()
    o.ekran(masa, '7-il-onerisi')
    ver.click()
    p = masa.locator('.modal.zm-pt-modal')
    p.wait_for()
    ortak.bekle(masa, lambda: p.locator('.zm-pt-recv input:checked').count() == 1 and 'Suriye' in p.locator('.zm-pt-summary').inner_text(), ne='alıcı hazır / receiver picked')
    o.ekran(masa, '7b-il-aktar')
    hata(masa.evaluate("() => Object.keys(window.zorbyStore.raw.countries || {}).length") != 0, 'sınır kendiliğinden değişti / the border changed on its own')
    kapat(masa, p)

    # O19: kendi isi rozeti artirmaz, tarafsiz ciftler katta, hizli gun dugmeleri
    rozet = masa.locator('#left-tab-updates-badge')
    hata(rozet.is_visible(), f'kendi işi rozette / own work on the badge: {rozet.inner_text() if rozet.is_visible() else ""}')
    masa.evaluate(OP_JS, ['party:create', {'name': 'Batı 54', 'faction': {}}])
    masa.evaluate(OP_JS, ['party:create', {'name': 'Doğu 54', 'faction': {}}])
    masa.locator(sec('sekme', ad='war')).click()
    kat = masa.locator('#panel-war .war-neutral')
    if not kat.is_visible():
        masa.locator('#panel-war details[data-sec="factions"] > summary').click()
    kat.locator('summary').scroll_into_view_if_needed()
    hata(kat.evaluate('(d) => d.open') or not kat.locator('summary').inner_text().startswith('Tarafsız ilişkiler ('), 'tarafsız çiftler katta değil / neutral pairs are not folded')
    once = masa.locator('#panel-war .war-relations > .party-rel').count()
    kat.locator('summary').click()
    kat.locator('[data-field$=".hostile"]').first.click()
    ortak.bekle(masa, lambda: masa.locator('#panel-war .war-relations > .party-rel').count() == once + 1, ne='düşman olan çift üste çıkar / a hostile pair moves up')
    o.ekran(masa, '7d-iliskiler')
    masa.evaluate("() => { import('/js/roundend.js').then((m) => { m.openRoundEnd(); }); }")
    p = masa.locator('.modal:has(.re-quick)')
    p.wait_for()
    p.get_by_role('button', name='+3 ay').click()
    ortak.bekle(masa, lambda: '04/06/2026' in p.locator('.re-preview').inner_text(), ne='+3 ay / +3 months')
    o.ekran(masa, '7e-ilerlet')
    kapat(masa, p)

    # 5. puanin ne ise yaradigi
    baslik = masa.locator(ALAN.format(f"u.{k['piy']}.head"))
    if not baslik.is_visible():
        masa.locator('#panel-war details[data-sec="catalog"] > summary').click()
    baslik.scroll_into_view_if_needed()
    baslik.click()
    soru = masa.locator(f'#panel-war [data-hint="{k["piy"]}.speed"]')
    ortak.bekle(masa, lambda: 'taarruzun ilk adımlarında' in soru.inner_text(), ne='puan açıklaması / the score hint')
    soru.scroll_into_view_if_needed()
    o.ekran(masa, '7c-puan')

    # 6. delege hicbirini gormez
    ham = rakip.evaluate("() => JSON.stringify(window.zorbyStore.raw)")
    for x in ('realWar', 'spotShare', 'reasons', 'ownConditions'):
        hata(x in ham, f'delegede {x} / a delegate received {x}')

    # 7. 375 px, Ingilizce
    _, tel, _ = o.baglam('tel', kip='telefon', boyut=(375, 812), dil='en')
    o.giris(tel, 'kriz_masasi')
    tel.evaluate(VUR_JS, [k['top'], k['hedef']])
    p = pencere(tel)
    ortak.bekle(tel, lambda: 'Counter-fire expected' in p.inner_text(), ne='EN karşı ateş / counter-fire')
    p.locator('.bat-conditions').scroll_into_view_if_needed()
    o.ekran(tel, '8-tel-vurus')
    sig(tel, 'vuruş penceresi')
    kapat(tel, p)
    tel.evaluate("(id) => { import('/js/battle.js').then((m) => m.openReport(id)); }", rid)
    r = tel.locator(S['rapor_penceresi'])
    r.locator('.rep-why').wait_for()
    hata('Why it ended this way' not in r.inner_text() or 'lasted about 3 days' not in r.inner_text(), 'EN rapor başı / report head')
    o.ekran(tel, '9-tel-rapor')
    sig(tel, 'rapor')


SENARYO = dict(ad='s54', baslik=('Gerçekçi savaş', 'Realistic war'), kos=kos)
