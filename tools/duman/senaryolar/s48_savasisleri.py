# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s48: savasin gunluk isleri (SPEC-v44 1). Demo
# komitede (eski, yari dolu) masa, iki delege ve 375 px telefonda masa. Butun sayilar oyun verisidir. Olcut:
#  - yeni birlik "Kuzey 48 Tank 1" gibi dogar; kendi tarafi "Tank 1", oteki taraf yalniz ikonun adini gorur
#  - "Bültene gönder" sonrasi bildirim "Sonuçları uygula" der, listede "Uygulanmadı" isareti kalkar
#  - karsi ikonlar ekranda ayrilir, kayitli yer degismez
#  - raporda ve coklu secimde toplu ikmal ve onarim: tek islem, kac birlik atlandigi yazilir, tek Ctrl+Z
#  - birliksiz sehir sag tikla uzaktan vurulur; raporda yalniz sivil kayip
#  - kirilan birlik raporda yazan yere cekilir: kutu acik gelir, oklar haritada gorunur, kayitli yer tek Ctrl+Z ile doner, secim hatirlanir
#  - yol denizden geciyorsa "Denizden çıkarma" kutusu cikar, karadan gecerken cikmaz; isaretlenince birlik karsi kiyiya cikar
#  - ikmali kesik birlik tarihle erir, sinira gelince "Teslim olabilir" der; delege hicbir yerde gormez
#  - 50 rapor dolunca en eski catisma "Eski çatışmalar"da kucuk satir olur, bilanco eksilmez
import re

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

SIFRE = 'Duman-48-Deneme'
ALAN = '[data-field="{}"]'
OP_JS = "([k, p]) => import('/js/api.js').then((m) => m.op(k, p))"
OGE_JS = "(id) => JSON.parse(JSON.stringify(window.zorbyStore.raw.items.find((i) => i.id === id) || null))"
GIT_JS = "([lat, lng, z]) => import('/js/map.js').then((m) => { m.getMap().setView([lat, lng], z, { animate: false }); })"
NOKTA_JS = """([lat, lng]) => import('/js/map.js').then(({ getMap }) => { const m = getMap(); const p = m.latLngToContainerPoint([lat, lng]);
  const r = m.getContainer().getBoundingClientRect(); return [p.x + r.left, p.y + r.top]; })"""
SIM_JS = "([a, b, n]) => import('/js/api.js').then((m) => m.op('battle:simulate', { sideA: [a], sideB: [b], seed: n, force: true })).then((r) => r.battle.id)"
AC_JS = "(id) => import('/js/battle.js').then((m) => { m.openReport(id); })"
IKON_JS = "(ids) => import('/js/render.js').then((m) => ids.map((id) => { const n = m.itemNodes(id)[0]; const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; }))"
ULKE = [39.2, 34.6]


def kur(o):
    t1, t2, kat, piy, tank, obus = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Kuzey 48', 'color': '#2563eb', 'account': {'username': 'kuzey48', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Güney 48', 'color': '#7c2d12', 'account': {'username': 'guney48', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Cephe 48', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 48', 'category': 'infantry'}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Tank 48', 'category': 'tank'}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Obüs 48', 'category': 'artillery'}},
    ]})
    fa, fb, kat = t1['faction']['id'], t2['faction']['id'], kat['layer']['id']
    piy, tank, obus = (x['unitType']['id'] for x in (piy, tank, obus))

    def birlik(baslik, taraf, lng, forces, ikon='zm:armor', **ek):
        return {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat, 'title': baslik, 'icon': {'key': ikon}, 'factionId': taraf,
                                                'geometry': {'type': 'Point', 'coordinates': [lng, ULKE[0]]}, 'forces': forces, **ek}}
    son = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'session:balance', 'patch': {'repairDays': 0}},
        {'kind': 'faction:relation', 'a': fa, 'b': fb, 'relation': 'hostile'},
        birlik('Kuzey Alayı', fa, 34.60, [{'typeId': tank, 'count': 300}, {'typeId': piy, 'count': 4000}]),
        birlik('Güney Alayı', fb, 34.63, [{'typeId': tank, 'count': 300}, {'typeId': piy, 'count': 4000}]),
        birlik('Kuşatılan', fa, 34.2, [{'typeId': piy, 'count': 900}], 'zm:infantry', ammo=30, cutOff=True),
        birlik('Topçu', fa, 34.9, [{'typeId': obus, 'count': 120}], 'zm:artillery'),
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat, 'title': 'Yeni Şehir', 'icon': {'key': 'mm:1546'}, 'geometry': {'type': 'Point', 'coordinates': [35.05, ULKE[0]]}}},
    ]})
    ids = [x['item']['id'] for x in son[3:]]
    return dict(fa=fa, fb=fb, kat=kat, piy=piy, a=ids[0], b=ids[1], kesik=ids[2], top=ids[3], sehir=ids[4])


def sig(sayfa, ne):
    t = denetim.yatay_tasma(sayfa)
    if t > 0:
        raise SenaryoHatasi(f'375 px {ne} yatay taşıyor / overflows at 375 px: {t}')


def rapor(sayfa, kimlik):
    sayfa.evaluate(AC_JS, kimlik)
    r = sayfa.locator(S['rapor_penceresi'])
    r.wait_for()
    return r


def kapat(sayfa, kutu):
    kutu.locator('.modal-head .icon-btn').first.click()
    kutu.wait_for(state='detached')


def temizle(sayfa):
    sayfa.evaluate("() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove())")


def bildirim(sayfa, desen):
    ortak.bekle(sayfa, lambda: re.search(desen, sayfa.locator(S['bildirim']).inner_text()), ne=f'bildirim / toast: {desen}')


# Cekilme oku harita ucusu bitince ekranin icinde durur
def ok_gorunur(sayfa):
    ortak.bekle(sayfa, lambda: sayfa.evaluate("() => { const n = document.querySelector('.zm-retreat-tip'); const r = n && n.getBoundingClientRect(); return !!r && r.left > 0 && r.right < innerWidth && r.top > 0 && r.bottom < innerHeight && !document.querySelector('.leaflet-zoom-anim'); }"), ne='çekilme oku / retreat arrow')
    if not sayfa.evaluate("() => { const b = document.querySelector('.zm-retreat-bar').getBoundingClientRect(); const r = document.querySelector('.zm-retreat-tip').getBoundingClientRect(); return b.height < 120 && (r.top > b.bottom || r.bottom < b.top); }"):
        raise SenaryoHatasi('çubuk oku örtüyor / the bar covers the arrow')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    k = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1366, 768))
    o.giris(masa, 'kriz_masasi')
    _, dost, _ = o.baglam('dost', kip='delege')
    o.giris_ham(dost, 'kuzey48', SIFRE)
    _, rakip, _ = o.baglam('rakip', kip='delege', tema='light')
    o.giris_ham(rakip, 'guney48', SIFRE)

    # 1. numarali ad: ikon secicide taraf secilir, ad kendiliginden
    masa.evaluate(GIT_JS, [38.5, 34.6, 8])
    adlar = []
    for i in range(2):
        temizle(masa)
        masa.locator(sec('arac', ad='marker')).click()
        x, y = masa.evaluate(NOKTA_JS, [38.4, 34.3 + i * 0.5])
        masa.mouse.click(x, y)
        masa.locator(S['secici_taraf']).wait_for()
        masa.locator('.zm-pick-grid .zm-pick-cell[data-key="zm:armor"]').first.click()
        masa.locator('.zm-pick-party .zm-party-chip', has_text='Kuzey 48').click()
        masa.locator('#modal-root .modal-foot .btn.primary').click()
        n = i + 1
        ortak.bekle(masa, lambda: masa.evaluate("(t) => window.zorbyStore.raw.items.some((i) => i.title === t)", f'Kuzey 48 Tank {n}'), ne=f'Kuzey 48 Tank {n}')
        adlar.append(f'Kuzey 48 Tank {n}')
    ADLAR_JS = "() => window.zorbyStore.raw.items.map((i) => i.title).filter((t) => /Tank( \\d)?$/.test(t)).sort()"
    acik = masa.evaluate("(t) => { const s = window.zorbyStore; const i = s.raw.items.find((x) => x.title === t); return i.layerId; }", adlar[0])
    masa.evaluate(OP_JS, ['layer:update', {'id': acik, 'patch': {'visibility': {'mode': 'public'}}}])
    ortak.bekle(rakip, lambda: rakip.evaluate(ADLAR_JS) == ['Zırhlı / Tank', 'Zırhlı / Tank'], ne='rakip numarasız ad görür / the opponent sees no number')
    ortak.bekle(dost, lambda: dost.evaluate(ADLAR_JS) == ['Tank 1', 'Tank 2'], ne='kendi tarafı görür / own side sees them')
    o.ekran(masa, '1-adlar')

    # 2. ust uste binen karsi ikonlar ekranda ayrilir
    masa.evaluate(GIT_JS, [ULKE[0], 34.615, 8])
    once = [masa.evaluate(OGE_JS, i)['geometry'] for i in (k['a'], k['b'])]

    def ayri():
        (ax, ay), (bx, by) = masa.evaluate(IKON_JS, [k['a'], k['b']])
        return ((ax - bx) ** 2 + (ay - by) ** 2) ** 0.5 >= 28
    ortak.bekle(masa, ayri, ne='karşı ikonlar ayrıldı / opposing icons are apart')
    o.ekran(masa, '2-ayrik')
    if once != [masa.evaluate(OGE_JS, i)['geometry'] for i in (k['a'], k['b'])]:
        raise SenaryoHatasi('kayıtlı yer değişti / the stored place changed')
    masa.evaluate(GIT_JS, [ULKE[0], 34.615, 13])
    ortak.bekle(masa, lambda: masa.locator('.zm-apart').count() == 0, ne='yakınlaşınca yerinde / in place when zoomed in')

    # 3. uygulanmamis rapor: bultene gonderince bildirimden uygulanir
    rid = masa.evaluate(SIM_JS, [k['a'], k['b'], 5])
    r = rapor(masa, rid)
    temizle(masa)
    r.get_by_role('button', name=re.compile('^(Bültene gönder|Post to bulletin)$')).click()
    r.wait_for(state='detached')
    bildirim(masa, 'henüz haritaya uygulanmadı')
    o.ekran(masa, '3-bildirim')
    masa.locator(sec('sekme', ad='war')).click()
    satir = masa.locator('#panel-war .war-battle').first
    if 'Uygulanmadı' not in satir.inner_text():
        raise SenaryoHatasi('listede Uygulanmadı işareti yok / no Not applied mark')
    o.ekran(masa, '4-liste')
    masa.locator(S['bildirim_geri_al']).click()
    ortak.bekle(masa, lambda: 'Uygulandı' in masa.locator('#panel-war .war-battle').first.inner_text(), ne='bildirimden uygulandı / applied from the toast')

    # 4. raporda toplu bakim
    bakim = masa.evaluate(OGE_JS, k['a'])
    if not (bakim.get('ammo', 100) < 100 and bakim.get('repairs')):
        raise SenaryoHatasi(f'çatışma cephane ya da onarım bırakmadı / no ammo or repairs left: {bakim}')
    r = rapor(masa, rid)
    kutu = r.locator('.rep-upkeep .zm-upkeep').first
    kutu.locator(ALAN.format('upkeep.repair')).scroll_into_view_if_needed()
    o.ekran(masa, '5-rapor-bakim')
    temizle(masa)
    kutu.locator(ALAN.format('upkeep.repair')).click()
    bildirim(masa, r'1 birlik: \d+ araç onarıldı')
    ortak.bekle(masa, lambda: kutu.locator(ALAN.format('upkeep.repair')).count() == 0, ne='işi biten düğme kalkar / a finished button goes away')
    kapat(masa, r)

    # 5. coklu secim: kesik birlik atlanir ve soylenir; tek geri al
    masa.evaluate(GIT_JS, [ULKE[0], 34.5, 9])
    masa.evaluate("(ids) => window.zorbyStore.selectMany(ids)", [k['a'], k['b'], k['kesik']])
    panel = masa.locator('#multisel')
    ikmal = panel.locator(ALAN.format('upkeep.supply'))
    ikmal.wait_for()
    o.ekran(masa, '6-coklu')
    temizle(masa)
    ikmal.click()
    bildirim(masa, r'2 birlik ikmal edildi.*ikmal hattı kesik: 1')
    if masa.evaluate(OGE_JS, k['a']).get('ammo') is not None or masa.evaluate(OGE_JS, k['kesik']).get('ammo') != 30:
        raise SenaryoHatasi('ikmal yanlış birliklere / wrong units resupplied')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, k['a']).get('ammo', 100) < 100 and masa.evaluate(OGE_JS, k['b']).get('ammo', 100) < 100, ne='tek geri al / one undo')
    masa.keyboard.press('Escape')

    # 5b. komutanlik panelinde ayni dugmeler (kendisi ve baglilari)
    masa.evaluate(OP_JS, ['command:create', {'reqId': 'duman48komutanlik', 'itemId': k['a'], 'level': 'brigade', 'members': [k['kesik']]}])
    masa.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", k['a'])
    bolum = masa.locator('#inspector .cmd-sec ' + ALAN.format('upkeep.supply'))
    bolum.scroll_into_view_if_needed()
    o.ekran(masa, '6b-komutanlik')
    temizle(masa)
    bolum.click()
    bildirim(masa, r'1 birlik ikmal edildi.*ikmal hattı kesik: 1')

    # 6. sehri vur
    masa.evaluate("() => window.zorbyStore.select(null)")
    masa.evaluate(GIT_JS, [ULKE[0], 35.0, 10])
    temizle(masa)
    x, y = masa.evaluate(NOKTA_JS, [ULKE[0], 35.05])
    masa.mouse.click(x, y, button='right')
    menu = masa.locator(S['sag_tik_menusu'])
    menu.wait_for()
    o.ekran(masa, '7-sehir-menu')
    masa.get_by_role('menuitem', name='Uzaktan vur…', exact=True).click()
    p = masa.locator('#modal-root .modal.bat-modal')
    p.wait_for()
    o.ekran(masa, '8-sehir-vur')
    p.locator('.modal-foot .btn.primary').click()
    r = masa.locator(S['rapor_penceresi'])
    r.wait_for(timeout=20000)
    o.ekran(masa, '9-sehir-rapor')
    metin = r.inner_text()
    if 'Hedef birliği olmayan bir yerleşim' not in metin or 'Hedef bir tesis' in metin or 'yerleşim yeri vuruldu' not in metin or not re.search(r'~\d+ sivil', metin) or r.locator('.rep-fac').count():
        raise SenaryoHatasi('şehir raporu yalnız sivil kayıp yazmalı / the city report should list only civilian casualties')
    kapat(masa, r)

    # 7. 50 rapordan sonra: eski catisma satiri, bilanco eksilmez
    SAY_JS = "() => { const b = window.zorbyStore.raw.battles; return [b.filter((x) => !x.total).length, b.filter((x) => x.total).length]; }"
    masa.evaluate("""async ([a, b]) => { const { op } = await import('/js/api.js');
      for (let i = 0; i < 52; i++) { const r = await op('battle:simulate', { sideA: [a], sideB: [b], seed: 100 + i, rounds: 2, force: true }); await op('battle:apply', { id: r.battle.id, impact: false }); } }""", [k['kesik'], k['b']])
    ortak.bekle(masa, lambda: masa.evaluate(SAY_JS) == [50, 3], ms=20000, ne='50 rapor ve 3 toplam / 50 reports and 3 totals')
    eski = masa.locator('#panel-war .war-battle-olds')
    eski.locator('summary').scroll_into_view_if_needed()
    eski.locator('summary').click()
    if eski.locator('.war-battle-old').count() != 3 or 'asker' not in eski.inner_text():
        raise SenaryoHatasi(f'eski çatışma satırları / older battle rows: {eski.inner_text()}')
    o.ekran(masa, '10-eski')
    bilanco = masa.locator(S['savas_bolum'].format(ad='tally'))
    if '53 çatışma' not in bilanco.inner_text():
        raise SenaryoHatasi(f'bilanço eksildi / the tally lost battles: {bilanco.inner_text()[:200]}')

    # 8. geri cekilme: guclu Kuzey, zayif Guney
    temizle(masa)
    birlik = lambda ad_, taraf, lng, lat, n, **ek: masa.evaluate(OP_JS, ['item:create', {'item': {'type': 'marker', 'layerId': k['kat'], 'title': ad_, 'icon': {'key': 'zm:infantry'},
        'factionId': taraf, 'geometry': {'type': 'Point', 'coordinates': [lng, lat]}, 'forces': [{'typeId': k['piy'], 'count': n}], **ek}}])['item']['id']
    guclu = birlik('Kuzey Kolordusu', k['fa'], 33.0, 38.6, 9000)
    zayif = birlik('Güney Taburu', k['fb'], 33.01, 38.6, 1200)
    siper = birlik('Güney Siperi', k['fb'], 33.005, 38.604, 900, fort='trench')
    masa.evaluate(GIT_JS, [38.6, 33.0, 9])
    rid = masa.evaluate("([a, b]) => import('/js/battle.js').then(async (m) => { const { op } = await import('/js/api.js'); const { iconKm } = await import('/js/retreat.js'); const r = await op('battle:simulate', { sideA: [a], sideB: b, seed: 3, rounds: 12, retreatKm: iconKm() }); return r.battle.id; })", [guclu, [zayif, siper]])
    r = rapor(masa, rid)
    kutu = r.locator('.rep-retreat')
    secim = kutu.locator(ALAN.format('rep.retreat'))
    if not secim.is_checked():
        raise SenaryoHatasi('geri çekilme kutusu açık gelmedi / the box should start ticked')
    if 'geri çekilir' not in kutu.inner_text() or 'tahkimatını bırakmaz' not in kutu.inner_text():
        raise SenaryoHatasi(f'çekilme satırları / retreat lines: {kutu.inner_text()}')
    o.ekran(masa, '13-cekilme-rapor')
    secim.uncheck() # kutunun hali haritaya gidip donunce kalir
    kutu.locator(ALAN.format('rep.retreatShow')).click()
    r.wait_for(state='detached')
    don = masa.locator(ALAN.format('retreat.back'))
    don.wait_for()
    ok_gorunur(masa)
    o.ekran(masa, '14-cekilme-ok')
    don.click()
    r = masa.locator(S['rapor_penceresi'])
    r.wait_for()
    if masa.locator('.zm-retreat-tip').count():
        raise SenaryoHatasi('oklar haritada kaldı / the arrows stayed on the map')
    if r.locator(ALAN.format('rep.retreat')).is_checked():
        raise SenaryoHatasi('kapatılan çekilme kutusu geri açıldı / the unticked box came back ticked')
    yer = masa.evaluate(OGE_JS, zayif)['geometry']
    masa.evaluate("([id]) => import('/js/api.js').then((m) => m.op('battle:apply', { id, retreat: true }))", [rid])
    kapat(masa, r)
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, zayif)['geometry'] != yer, ne='birlik çekildi / the unit fell back')
    masa.evaluate(GIT_JS, [38.6, 33.05, 9])
    o.ekran(masa, '15-cekildi')
    r = rapor(masa, rid)
    if 'geri çekildi' not in r.locator('.rep-retreat').inner_text():
        raise SenaryoHatasi('uygulanmış rapor çekilmeyi yazmıyor / the applied report should say it')
    kapat(masa, r)
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, zayif)['geometry'] == yer, ne='tek geri al / one undo')

    # 9. cikarma: kutu yalniz yol denizden geciyorsa
    cikan = birlik('Kuzey Çıkarma', k['fa'], 32.83, 36.10, 6000)
    ada = birlik('Güney Adası', k['fb'], 33.2, 35.22, 2500)
    ac = "([a, b]) => import('/js/battle.js').then((m) => { m.openBattleDialog({ sideA: [a], sideB: [b] }); })"
    masa.evaluate(ac, [guclu, k['b']])
    p = masa.locator('#modal-root .modal.bat-modal')
    p.wait_for()
    p.locator('.bat-advance-sum').wait_for()
    masa.evaluate("() => import('/js/sea-path.js').then((m) => m.loadSeaPath())")
    if p.locator('.bat-landing').is_visible():
        raise SenaryoHatasi('karadan giden yolda çıkarma kutusu / a landing box on a land route')
    kapat(masa, p)
    masa.evaluate(ac, [cikan, ada])
    p.wait_for()
    cikar = p.locator(ALAN.format('battle.landing'))
    cikar.wait_for()
    cikar.scroll_into_view_if_needed()
    cikar.check()
    o.ekran(masa, '16-cikarma-kutu')
    p.locator('.modal-foot .btn.primary').click()
    r = masa.locator(S['rapor_penceresi'])
    r.wait_for(timeout=30000)
    if 'denizden çıktı' not in r.inner_text() or 'Denizden çıkarma: Kuzey Çıkarma' not in r.inner_text():
        raise SenaryoHatasi(f'çıkarma raporu / landing report: {r.inner_text()[:600]}')
    o.ekran(masa, '17-cikarma-rapor')
    kapat(masa, r)
    # kutusuz kosulan rapordan tek dokunusla cikarma
    rid = masa.evaluate("([a, b]) => import('/js/api.js').then((m) => m.op('battle:simulate', { sideA: [a], sideB: [b], advance: true, seed: 2 })).then((r) => r.battle.id)", [cikan, ada])
    r = rapor(masa, rid)
    tek = r.locator(ALAN.format('rep.landing'))
    tek.scroll_into_view_if_needed()
    o.ekran(masa, '18-cikarma-dugme')
    tek.click()
    ortak.bekle(masa, lambda: 'denizden çıktı' in r.inner_text(), ms=30000, ne='çıkarmayla yeniden / again with a landing')
    kapat(masa, r)

    # 10. kusatma: denge kapaliyken (eski komite) erimez; acilinca tarihle erir
    masa.evaluate(OP_JS, ['session:balance', {'patch': {'siegeDrain': 0}}])
    once = masa.evaluate(OGE_JS, k['kesik'])
    ileri = masa.locator('.zm-gd-step[data-step="month"]')
    if not ileri.is_visible():
        masa.locator('.zm-gamedate').click()
    masa.locator('.zm-gd-step[data-step="month"]').click()
    ortak.bekle(masa, lambda: masa.evaluate("() => window.zorbyStore.raw.session.settings.gameDate") == '2026-04-01', ne='+1 ay')
    if masa.evaluate(OGE_JS, k['kesik']) != once:
        raise SenaryoHatasi('denge kapalıyken kuşatma eritti / wear while the setting is off')
    masa.evaluate(OP_JS, ['session:balance', {'patch': {'siegeDrain': 1}}])
    masa.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", k['kesik'])
    temizle(masa)
    for ay in ('2026-05-01', '2026-06-01'):
        masa.locator('.zm-gd-step[data-step="month"]').click()
        ortak.bekle(masa, lambda: masa.evaluate("() => window.zorbyStore.raw.session.settings.gameDate") == ay, ne=ay)
    bildirim(masa, 'Teslim olabilir: Kuşatılan')
    eriyen = masa.evaluate(OGE_JS, k['kesik'])
    if eriyen.get('ammo') != 0 or eriyen.get('siege', {}).get('days') != 61:
        raise SenaryoHatasi(f'erime / wear: {eriyen}')
    masa.evaluate(GIT_JS, [ULKE[0], 34.2, 10])
    masa.locator('.zm-yield-badge').first.wait_for()
    masa.locator('#inspector [data-field="yield"]').wait_for()
    durum = masa.locator('#inspector [data-field="siege"]')
    if not durum.is_visible():
        masa.locator('#inspector .war-state-sec > summary').click()
    durum.wait_for()
    durum.scroll_into_view_if_needed()
    o.ekran(masa, '19-kusatma')
    for s_ in (dost, rakip):
        if 'siege' in s_.evaluate("() => JSON.stringify(window.zorbyStore.raw.items)") or s_.locator('.zm-yield-badge').count():
            raise SenaryoHatasi('delege kuşatmayı görüyor / a delegate sees the siege')
    masa.locator(sec('sekme', ad='war')).click()
    denge = masa.locator(ALAN.format('bal.siegeDrain.1'))
    if not denge.is_visible():
        for b_ in masa.locator('#panel-war details:not([open]) > summary, #panel-war .war-balance-open').all():
            if b_.is_visible() and re.search('Denge|Lojistik', b_.inner_text()):
                b_.click()
    denge.scroll_into_view_if_needed()
    o.ekran(masa, '20-denge')

    # 11. 375 px
    _, tel, _ = o.baglam('tel', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    r = rapor(tel, tel.evaluate("() => window.zorbyStore.raw.battles.filter((b) => b.applied && !b.total).at(-1).id"))
    r.locator('.rep-upkeep').scroll_into_view_if_needed()
    o.ekran(tel, '11-tel-rapor')
    sig(tel, 'rapor')
    kapat(tel, r)
    tel.evaluate("(ids) => window.zorbyStore.selectMany(ids)", [k['a'], k['b'], k['kesik']])
    tel.locator('#multisel ' + ALAN.format('upkeep.supply')).scroll_into_view_if_needed()
    o.ekran(tel, '12-tel-coklu')
    sig(tel, 'seçim paneli')
    kucuk = tel.locator('#multisel .zm-upkeep').evaluate("(p) => [...p.querySelectorAll('button')].filter((n) => n.getBoundingClientRect().height < 40).length")
    if kucuk:
        raise SenaryoHatasi(f'40 px altında dokunma alanı / touch target under 40 px: {kucuk}')
    tel.keyboard.press('Escape')
    rid = tel.evaluate("([a, b]) => import('/js/api.js').then((m) => m.op('battle:simulate', { sideA: [a], sideB: [b], seed: 3, rounds: 12 })).then((r) => r.battle.id)", [guclu, zayif])
    r = rapor(tel, rid)
    r.locator('.rep-retreat').scroll_into_view_if_needed()
    o.ekran(tel, '21-tel-cekilme')
    sig(tel, 'çekilme bölümü')
    r.locator(ALAN.format('rep.retreatShow')).click()
    don = tel.locator(ALAN.format('retreat.back'))
    don.wait_for()
    ok_gorunur(tel)
    o.ekran(tel, '22-tel-ok')
    sig(tel, 'çekilme okları')
    don.click()
    r.wait_for()
    kapat(tel, r)
    tel.evaluate(ac, [cikan, ada])
    p = tel.locator('#modal-root .modal.bat-modal')
    p.wait_for()
    cikar = p.locator(ALAN.format('battle.landing'))
    cikar.wait_for()
    cikar.scroll_into_view_if_needed()
    o.ekran(tel, '23-tel-cikarma')
    sig(tel, 'çatışma penceresi')
    kapat(tel, p)
    tel.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", k['kesik'])
    tel.locator('#inspector [data-field="yield"]').wait_for()
    o.ekran(tel, '24-tel-kusatma')


SENARYO = dict(ad='s48', baslik=('Savaşın günlük işleri', 'Everyday work of the war'), kos=kos)
