# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s41: savasin ulkelere etkisi ve takviye
# (SPEC-v41 2, 3). Masa, Turkiye delegasyonu, 375 px telefonda masa. Butun sayilar oyun verisidir. Olcut:
#  - taraf kartinda "Ülkesi: Suriye" satiri; listeden degistirilir, "Kendiliğinden" adiyla geri bulur
#  - catisma raporunda "Ülkelere etkisi": iki ulke, yorgunluk cubugu; kutu acik gelir; uygulaninca kartlara o rakamlar yazilir
#  - Durum ekraninda "Savaş yorgunluğu" kadrani (catismadan once yok), delegasyonda da
#  - "Takviye et": bedel yazar, sayi artar, kasa o kadar duser, defterde "Takviye"; aylik nette "Ordu"; Ctrl+Z ikisini geri alir
#  - denge: "Kapalı" secilince raporun bolumu kapali oldugunu soyler
#  - delege takviye dugmesi ve taraf ulkesi gormez; telefonda rapor ve takviye penceresi tasmaz
import re

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

SIFRE = 'Duman-41-Deneme'
ALAN = '[data-field="{}"]'
GOV_JS = "(id) => JSON.parse(JSON.stringify(window.zorbyStore.raw.govs[id] || null))"
SAYI_JS = "(id) => window.zorbyStore.raw.items.find((i) => i.id === id).forces[0].count"
KUR_JS = """async (id) => { const M = await import('/js/gov-model.js'); const { op } = await import('/js/api.js');
  await op('gov:update', { id, patch: M.setupPatch({ kind: 'middle', size: 'm', currency: 'USD' }) }); }"""
SEC_OGE = "(id) => window.zorbyStore.select({ kind: 'item', id })"
AC_JS = "(id) => import('/js/gov-dialog.js').then((m) => { m.openGovDialog(id); })"
RAPOR_JS = """async ([a, b]) => { const { op } = await import('/js/api.js'); const r = await op('battle:simulate', { sideA: [a], sideB: [b], seed: 5, force: true });
  (await import('/js/battle.js')).openReport(r.battle); return r.battle.id; }"""
GOV = '#modal-root .modal.gov-modal'


def kur(o):
    t1, t2, kat, tur = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Kuzey 41', 'color': '#2563eb', 'account': {'username': 'kuzey41', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye', 'color': '#7c2d12', 'account': {'username': 'guney41', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Cephe 41', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 41', 'category': 'infantry'}},
    ]})
    fa, fb = t1['faction']['id'], t2['faction']['id']

    def birlik(baslik, taraf, lng):
        return {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat['layer']['id'], 'title': baslik, 'icon': {'key': 'zm:infantry'}, 'factionId': taraf,
                                                'geometry': {'type': 'Point', 'coordinates': [lng, 38.9]}, 'forces': [{'typeId': tur['unitType']['id'], 'count': 60000}]}}
    son = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'faction:relation', 'a': fa, 'b': fb, 'relation': 'hostile'},
        birlik('Kuzey Tümeni', fa, 35.0), birlik('Güney Tümeni', fb, 35.01),
        {'kind': 'session:balance', 'patch': {'woundedReturn': 0}},  # yarali donusu kapali: takviye kaybin hepsini tamamlar
    ]})
    return t1['profile']['id'], fa, fb, son[2]['item']['id'], son[3]['item']['id']


def rapor_ac(sayfa, a, b):
    sayfa.evaluate(RAPOR_JS, [a, b])
    r = sayfa.locator(S['rapor_penceresi'])
    r.wait_for(timeout=20000)
    return r


def pencere_kapat(sayfa, kutu):
    kutu.get_by_role('button', name=ad('kapat')).last.click()
    kutu.wait_for(state='detached')


def kos(o):
    o.ek_sifreler.append(SIFRE)
    prof, fa, fb, at, bt = kur(o)
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    for u in ('TUR', 'SYR'):
        masa.evaluate(KUR_JS, u)
    masa.evaluate("([id, p]) => import('/js/api.js').then((a) => a.op('gov:update', { id, patch: { delegation: { profiles: [p], groups: [] } } }))", ['TUR', prof])
    _, dost, _ = o.baglam('dost', kip='delege', tema='light')
    o.giris_ham(dost, 'kuzey41', SIFRE)

    # 1. tarafin ulkesi: delegasyondan (Kuzey) ve adindan (Suriye) kendiliginden; elle degisir
    masa.locator(sec('sekme', ad='profiles')).click()
    masa.locator(f'[data-field="card.{fb}"]').click()
    satir = masa.locator('.party-country')
    satir.wait_for()
    if 'Suriye (kendiliğinden)' not in satir.inner_text():
        raise SenaryoHatasi(f'ülke addan bulunmadı / country not found from the name: {satir.inner_text()}')
    masa.locator(ALAN.format(f'ctry.{fb}')).click()
    masa.locator(ALAN.format(f'ctry.{fb}.pick')).select_option('-')
    ortak.bekle(masa, lambda: 'yok' in masa.locator('.party-country').inner_text(), ne='ülkesi yok / no country')
    masa.locator(ALAN.format(f'ctry.{fb}')).click()
    masa.locator(ALAN.format(f'ctry.{fb}.pick')).select_option('')
    ortak.bekle(masa, lambda: 'Suriye (kendiliğinden)' in masa.locator('.party-country').inner_text(), ne='kendiliğinden / automatic again')

    # 2. rapor ve uygulama
    once = {u: masa.evaluate(GOV_JS, u) for u in ('TUR', 'SYR')}
    r = rapor_ac(masa, at, bt)
    satirlar = r.locator('.wi-row')
    ortak.bekle(masa, lambda: satirlar.count() == 2, ne='iki ülke satırı / two country rows')
    if not r.locator(ALAN.format('rep.impact')).is_checked() or r.locator('.wi-tired').count() != 2:
        raise SenaryoHatasi('kutu kapalı ya da yorgunluk çubuğu yok / box off or no fatigue bar')
    metin = r.locator('.wi-row[data-owner="TUR"]').inner_text()
    oldu = int(re.search(r'([\d.]+) asker', metin).group(1).replace('.', ''))
    r.locator(S['rapor_uygula']).click()

    def atla():
        dugme = masa.locator(S['canlandirma_atla'])
        if dugme.count() and dugme.first.is_visible():
            dugme.first.click()

    def islendi():
        atla()
        return (masa.evaluate(GOV_JS, 'TUR').get('shocks') or {}).get('war')
    ortak.bekle(masa, islendi, ms=30000, ne='kayıp ülkeye işlendi / losses reached the country')
    fark = once['TUR']['econ']['population'] - masa.evaluate(GOV_JS, 'TUR')['econ']['population']
    if fark != oldu:
        raise SenaryoHatasi(f'rapor {oldu} dedi, nüfus {fark} azaldı / report said {oldu}, population fell by {fark}')
    # Kayip ulkeye gosterim baslamadan da islenebilir: atlama dugmesi rapor acilana kadar izlenir
    r = masa.locator(S['rapor_penceresi'])

    def rapor_acildi():
        if r.count() and r.first.is_visible():
            return True
        atla()
        return False
    ortak.bekle(masa, rapor_acildi, ms=30000, ne='rapor yeniden açıldı / report opened again')
    r.locator('.wi-row').first.wait_for()
    if r.locator(ALAN.format('rep.impact')).count():
        raise SenaryoHatasi('uygulanmış raporda kutu duruyor / box still on an applied report')
    pencere_kapat(masa, r)

    # 3. Durum ekrani: kadran masada ve delegasyonda
    for s in (masa, dost):
        s.evaluate(AC_JS, 'TUR')
        s.locator(GOV + ' [data-stat="war"]').wait_for()
        if 'sönüyor' not in s.locator(GOV + ' [data-stat="war"]').inner_text():
            raise SenaryoHatasi('kadran söndüğünü söylemiyor / the dial does not say it is fading')
    masa.keyboard.press('Escape')
    masa.locator(GOV).wait_for(state='detached')

    # 4. takviye
    kasa, sayi = masa.evaluate(GOV_JS, 'TUR')['econ']['budget'], masa.evaluate(SAYI_JS, at)
    masa.evaluate(SEC_OGE, at)
    masa.locator('#inspector ' + ALAN.format('unit-reinforce')).click()
    p = masa.locator('#modal-root .modal').last
    p.locator('.rf-size').nth(2).click()
    if 'Türkiye' not in p.locator('.rf-cost').inner_text():
        raise SenaryoHatasi('bedel satırı yok / no cost line')
    p.locator('.modal-foot .btn.primary').click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.evaluate(SAYI_JS, at) == 60000, ne='eksikler tamamlandı / losses replaced')
    g = masa.evaluate(GOV_JS, 'TUR')
    if not g['econ']['budget'] < kasa or g['ledger'][-1]['src']['army'] != kasa - g['econ']['budget']:
        raise SenaryoHatasi('bedel kasadan düşmedi / the cost did not leave the treasury')
    masa.keyboard.press('Escape')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(SAYI_JS, at) == sayi and masa.evaluate(GOV_JS, 'TUR')['econ']['budget'] == kasa, ne='tek geri al / one undo')

    # 5. ordu satiri: capanin ustundeki birlik aylik nete girer
    masa.evaluate("(id) => import('/js/api.js').then((a) => a.op('unit:reinforce', { ids: [id], size: 'p50' }))", at)
    for s in (masa, dost):
        if s is masa:
            s.evaluate(AC_JS, 'TUR')
        s.locator(GOV + ' .gov-net-item[data-part="army"]').wait_for()
    masa.keyboard.press('Escape')

    # 6. denge: kapali
    masa.locator(sec('sekme', ad='war')).click()
    bolum = masa.locator(ALAN.format('bal.economyImpact.0'))
    if not bolum.is_visible():
        masa.locator('#panel-war details.war-sec[data-sec="balance"] > summary').click()
    bolum.click()
    ortak.bekle(masa, lambda: masa.evaluate("() => window.zorbyStore.raw.balance.economyImpact") == 0, ne='etki kapalı / effect off')
    r = rapor_ac(masa, at, bt)
    ortak.bekle(masa, lambda: 'kapalı' in r.locator('.wi-slot').inner_text(), ne='rapor kapalı diyor / the report says off')
    pencere_kapat(masa, r)
    masa.locator(ALAN.format('bal.economyImpact.1')).click()

    # 7. delege: takviye dugmesi ve taraf ulkesi yok
    if dost.locator(ALAN.format('unit-reinforce')).count() or 'country' in str(dost.evaluate("() => window.zorbyStore.raw.factions || []")):
        raise SenaryoHatasi('delege takviye ya da taraf ülkesi görüyor / a delegate sees reinforcement or the party country')

    # 8. 375 px
    _, tel, _ = o.baglam('tel', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    r = rapor_ac(tel, at, bt)
    r.locator('.wi-row').first.wait_for()
    if denetim.yatay_tasma(tel) > 0:
        raise SenaryoHatasi('375 px rapor yatay taşıyor / the report overflows at 375 px')
    pencere_kapat(tel, r)
    tel.evaluate("(id) => import('/js/reinforce.js').then((m) => { m.openReinforce([id]); })", at)
    tel.locator('.rf-size').first.wait_for()
    if denetim.yatay_tasma(tel) > 0:
        raise SenaryoHatasi('375 px takviye penceresi yatay taşıyor / the reinforcement window overflows at 375 px')


SENARYO = dict(ad='s41', baslik=('Savaşın ülkelere etkisi ve takviye', 'War effects on countries and reinforcement'), kos=kos)
