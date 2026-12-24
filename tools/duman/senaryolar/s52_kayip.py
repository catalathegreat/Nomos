# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s52: murettebat, cevrilen birlik ve esirin donusu
# (SPEC-v46 Y1, O11). s51'in yari dolu eski komitesi. Butun rakamlar oyun verisidir. Olcut:
#  - uc yani dusmanla cevrili birligin panelinde ve Savas sekmesinde "İkmalini kes"; tek tik keser, oneri kalkar, tek Ctrl+Z
#  - sonuc uygulaninca yeni cevrilen birlik bildirilir; ikon tasinirken bildirim yok
#  - raporda yok olan tankin murettebati, "Ülkelere etkisi" ve Bilanco'da payi yazar
#  - "Serbest bırak" geldigi birligi onerir; donenler "asker iyileşiyor" olur; tek Ctrl+Z defteri ve birligi getirir
#  - delege hicbirini gormez; 375 px: kutu, serit ve pencere tasmaz, hedefler en az 44 px; Ingilizce ekran
import json

import ortak
from senaryolar.s39_kurborc import telefon_denetimi, ALAN
from senaryolar.s51_gider import iste, kur, metin, OGE, PANEL, SEC_OGE, SIFRE

OP = "([k, p]) => import('/js/api.js').then((m) => m.op(k, p))"
KUTU = PANEL + '[data-field="pocket"]'
SERIT = '#panel-war .pocket-strip'
PENCERE = '#modal-root .modal'
HAM = "(ad) => JSON.parse(JSON.stringify(window.zorbyStore.raw[ad]))"


def op(sayfa, tur, veri):
    return sayfa.evaluate(OP, [tur, veri])


def bildirimsiz(sayfa):  # dis istek kesik: altlik bildirimi haritayi orter
    sayfa.evaluate("() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove())")


def cephe(masa):
    taraf = {f['name']: f['id'] for f in masa.evaluate(HAM, 'factions')}
    tur = {u['name']: u['id'] for u in masa.evaluate(HAM, 'unitTypes')}
    katman = next(k['id'] for k in masa.evaluate(HAM, 'layers') if k['name'] == 'Cephe 51')
    op(masa, 'faction:relation', {'a': taraf['Türkiye'], 'b': taraf['Suriye'], 'relation': 'hostile'})

    def koy(ad, f, yer, kuvvet, simge):
        return op(masa, 'item:create', {'item': {'type': 'marker', 'layerId': katman, 'title': ad, 'factionId': taraf[f], 'icon': {'key': simge}, 'geometry': {'type': 'Point', 'coordinates': yer},
                                                 'forces': [{'typeId': tur[k], 'count': n} for k, n in kuvvet.items()]}})['item']['id']
    kale = koy('Kuşatılan Tugay', 'Suriye', [38.0, 35.5], {'Piyade 51': 3000, 'Eski tank 51': 60}, 'zm:infantry')
    kollar = [koy(f'{i + 1}. Kol', 'Türkiye', [38.0 + dx, 35.5 + dy], {'Piyade 51': 6000, 'Tank 51': 100}, 'zm:armor') for i, (dx, dy) in enumerate([(0.15, 0), (-0.15, 0), (0, 0.13)])]
    return taraf, kale, kollar


def masa_akisi(o):
    _, masa, _ = o.baglam('masa', boyut=(1366, 900))
    o.giris(masa, 'kriz_masasi')
    taraf, kale, kollar = cephe(masa)

    # 1. cevrilen birlik: panel, Savas sekmesi, kesme, geri alma
    masa.evaluate(SEC_OGE, kale)
    masa.locator(KUTU).wait_for()
    iste('Çevrildi' in metin(masa.locator(KUTU)) and '1. Kol' in metin(masa.locator(KUTU)), metin(masa.locator(KUTU)), 'the encircled box')
    iste(not masa.locator('#toast-root .toast', has_text='Çevrildi').count(), 'ikon koyunca bildirim', 'a notice while placing icons')
    masa.locator('#left-tabs [data-tab="war"]').click()
    masa.locator(SERIT).wait_for()
    o.ekran(masa, '01-cevrildi')
    masa.locator(SERIT + ' ' + ALAN.format(f'pocket.{kale}.cut')).click()
    ortak.bekle(masa, lambda: masa.evaluate(OGE, kale).get('cutOff') is True and not masa.locator(SERIT).count() and not masa.locator(KUTU).count(), ne='ikmal kesildi / the supply was cut')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: not masa.evaluate(OGE, kale).get('cutOff') and masa.locator(SERIT).count() == 1, ne='geri al / undo')

    # 2. rapor: murettebat
    rapor = op(masa, 'battle:simulate', {'sideA': kollar, 'sideB': [kale], 'rounds': 12, 'seed': 4, 'postureA': 'attack', 'postureB': 'defend'})['battle']
    tank = next(s for s in rapor['sides'][1]['units'][0]['lines'] if s['category'] == 'tank')
    iste(sum(tank['crew'].values()) == (tank['lost'] - tank.get('damaged', 0)) * 4, json.dumps(tank), 'the crew of the lost tanks')
    masa.evaluate("(id) => import('/js/battle.js').then((b) => { b.openReport(id); })", rapor['id'])
    pen = masa.locator(PENCERE)
    pen.locator('.rep-crew').first.wait_for()
    pen.locator('.wi-row[data-owner="SYR"]').wait_for()
    pen.locator('.rep-crew').last.scroll_into_view_if_needed()
    iste('mürettebat:' in metin(pen.locator('.rep-crew').last), 'raporda mürettebat', 'the crew line in the report')
    o.ekran(masa, '02-rapor')
    masa.keyboard.press('Escape')
    pen.wait_for(state='detached')
    op(masa, 'battle:apply', {'id': rapor['id'], 'retreat': False})
    bildirimsiz(masa)
    bilanco = masa.locator('[data-sec="tally"]')
    if not bilanco.evaluate('(d) => d.open'):
        bilanco.locator('summary').first.click()
    bilanco.locator('.war-tally-crew').wait_for()
    o.ekran(masa, '03-bilanco')

    # 3. esirler birligine doner
    esir = next(f for f in masa.evaluate(HAM, 'factions') if f['id'] == taraf['Türkiye'])['held'][0]['count']
    masa.evaluate("(id) => { document.querySelector('.war-armies').open = true; }", taraf['Türkiye'])
    defter = masa.locator('.war-faction-box', has_text='Elindeki esirler: ').filter(has_text=f'{esir}').locator('.war-prisoners')
    iyilesen = lambda: sum(x['count'] for x in masa.evaluate(OGE, kale).get('recovering', []))
    yarali = iyilesen()  # savaşın yaralıları da aynı listede
    defter.locator('summary').click()
    defter.get_by_role('button', name='Serbest bırak').click()
    pen.wait_for()
    secili = pen.locator('.ac-tile.on')
    iste('Kuşatılan Tugay' in metin(secili), f'önerilen birlik: {metin(secili)}', 'the suggested unit')
    o.ekran(masa, '04-serbest')
    pen.locator('.btn.primary').click()
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: iyilesen() == yarali + esir, ne='esirler döndü / the prisoners returned')
    masa.evaluate(SEC_OGE, kale)
    durum = masa.locator(PANEL + '.war-state-sec > summary')
    ortak.bekle(masa, lambda: 'asker iyileşiyor' in metin(durum), ne='iyileşenler / the recovering')
    durum.scroll_into_view_if_needed()
    bildirimsiz(masa)
    o.ekran(masa, '05-dondu')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: iyilesen() == yarali and any(f.get('held') for f in masa.evaluate(HAM, 'factions')), ne='tek geri al / one undo')

    # 4. sonuc uygulaninca yeni cevrilen birlik bildirilir
    op(masa, 'item:update', {'id': kollar[0], 'patch': {'geometry': {'type': 'Point', 'coordinates': [38.9, 35.5]}}})
    ortak.bekle(masa, lambda: not masa.locator(SERIT).count(), ne='çember açıldı / the ring opened')
    son = op(masa, 'battle:simulate', {'sideA': [kollar[1]], 'sideB': [kale], 'rounds': 1, 'seed': 9})['battle']
    masa.evaluate("""([id, kol]) => import('/js/api.js').then(async (m) => {
      await m.op('item:update', { id: kol, patch: { geometry: { type: 'Point', coordinates: [38.15, 35.5] } } });
      await m.op('battle:apply', { id }); })""", [son['id'], kollar[0]])
    masa.locator('#toast-root .toast', has_text='Çevrildi: Kuşatılan Tugay').wait_for()
    o.ekran(masa, '06-bildirim')
    return kale


def oteki_ekranlar(o, kale):
    _, d, _ = o.baglam('turkiye', kip='delege')
    o.giris_ham(d, 'turkiye51', SIFRE)
    d.evaluate(SEC_OGE, kale)
    d.locator('#inspector').wait_for()
    iste(not d.locator('.pocket-box, .pocket-strip').count(), 'çevrilme delegede', 'the encirclement on a delegate screen')

    _, tel, _ = o.baglam('telefon', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    tel.evaluate(SEC_OGE, kale)
    tel.locator(KUTU).wait_for()
    bildirimsiz(tel)
    o.ekran(tel, '10-telefon-panel')
    telefon_denetimi(tel, KUTU, 'çevrilen birlik kutusu')
    tel.evaluate("""(id) => import('/js/prisoners-ui.js').then((m) => { const f = window.zorbyStore.raw.factions; const h = f.find((x) => x.held);
      m.freeDialog(h, f.find((x) => x.id === h.held[0].factionId), h.held[0].count); })""", kale)
    tel.locator(PENCERE).wait_for()
    telefon_denetimi(tel, PENCERE, 'esirleri bırakma penceresi')
    o.ekran(tel, '11-telefon-serbest')

    _, en, _ = o.baglam('en', dil='en', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    en.evaluate(SEC_OGE, kale)
    en.locator(KUTU).wait_for()
    en.locator('#left-tabs [data-tab="war"]').click()
    en.locator(SERIT).wait_for()
    bildirimsiz(en)
    iste('Encircled' in metin(en.locator(KUTU)) and 'is encircled' in metin(en.locator(SERIT)), 'İngilizce metin', 'the English text')
    o.ekran(en, '20-en')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kur(o)
    oteki_ekranlar(o, masa_akisi(o))


SENARYO = dict(ad='s52', baslik=('Mürettebat, çevrilen birlik ve esirler', 'Crews, encircled units and prisoners'), kos=kos)
