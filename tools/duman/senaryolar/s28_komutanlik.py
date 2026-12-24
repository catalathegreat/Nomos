# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s28: komutanliklar (SPEC-v25 5).
# Uc sekme: masa, Kuzey delegesi, Guney delegesi (dusman). Olcut:
#  - "Komutanlik koy": bir pencere, Shift+tiklarla uc komutanlik; adlar ayri; yalniz kendi tarafina acik dogar
#  - "Birlik bagla" kipi: haritada gercek tiklar birikir, yanlis taraf tiki kipi kapatmaz, gizli birlikte "kendi tarafına göster"
#    secenegi cikar; tek islemle baglanir
#  - Kuzey delegesi agaci ve bagli birlikleri salt okunur gorur; tik secer, bag cizgisi cizilir, coklu secim yazilmaz
#  - Guney delegesinin cercevelerinde, DOM'unda ve deposunda komutanlik adi, ozel seviyesi ve bag yok; gordugu dusman ikonu bagsiz gelir
#  - masa araya gizli komutanlik takinca ve gizli birlik baglayinca iki delegeye de ileti gitmez
#  - masada komutanlik ikonuna ve agac satirina cift tik hepsini secer (agacta satir kaymaz); sag tikta "buna baglama" secimi korur; silme penceresi baglilari uste verir
#  - 390 px'te delege agaci tasmaz
import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

KUZEY, GUNEY = 'Poyraz Tarafı', 'Lodos Tarafı'
SIFRE = 'Duman-28-Deneme'
SEVIYE = 'Zırhlı küme 28'
GIZLI_KOL = 'Saklı Kolordu 28'
PENCERE = '#modal-root .modal.cmd-modal'
ALAN = '#modal-root [data-field="{}"]'
AGAC = '#command-tree-host'
SATIR = '#command-tree-host .cmd-row[data-id="{}"]'
CUBUK = '#map-wrap > .zm-pickbar'
DEPO_JS = 'window.zorbyStore'
NOKTA_JS = """(id) => { const it = window.zorbyStore.view().itemsById.get(id); const [lng, lat] = it.geometry.coordinates;
  return import('/js/map.js').then((m) => { const p = m.getMap().latLngToContainerPoint([lat, lng]); const b = document.querySelector('#map').getBoundingClientRect();
    return [b.left + p.x, b.top + p.y]; }); }"""
GIT_JS = "([lat, lng, z]) => import('/js/map.js').then((m) => { m.getMap().setView([lat, lng], z, { animate: false }); })"
KOMUTLAR_JS = "() => window.zorbyStore.raw.items.filter((i) => i.command).map((i) => ({ id: i.id, ad: i.title, taraf: i.factionId }))"
SAY_JS = "() => { window.__n28 = 0; window.zorbyStore.on('change', (x) => { if (!x || !x.meta) window.__n28++; }); }"
CIZGI_JS = "() => { const p = document.querySelector('.leaflet-zCommand-pane path.zm-cmd-line'); return p ? (p.getAttribute('d') || '').split('M').length - 1 : 0; }"


def kapat_bildirim(m):
    for x in m.locator(S['bildirim_kapat']).all():
        if x.is_visible():
            x.click()


def tikla(m, oge, **ek):
    x, y = m.evaluate(NOKTA_JS, oge)
    m.mouse.click(x, y, **ek)


def kur(o):
    """On kosul: iki taraf ve girisi, katman, birlikler (soketle). Doner: kimlikler."""
    t1, t2, kat, tur = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': KUZEY, 'color': '#2563eb', 'account': {'username': 'poyraz28', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': GUNEY, 'color': '#7c2d12', 'account': {'username': 'lodos28', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Duman 28', 'visibility': {'mode': 'admin'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Piyade 28', 'category': 'infantry'}},
    ]})
    k, g = t1['faction']['id'], t2['faction']['id']
    kp, gp = t1['profile']['id'], t2['profile']['id']

    def birlik(ad, taraf, lng, gorenler, sayi):
        return {'kind': 'item:create', 'item': {
            'type': 'marker', 'layerId': kat['layer']['id'], 'title': ad, 'icon': {'key': 'zm:infantry'}, 'factionId': taraf,
            'geometry': {'type': 'Point', 'coordinates': [lng, 30]}, 'forces': [{'typeId': tur['unitType']['id'], 'count': sayi}],
            'visibility': {'mode': 'custom', 'allowedProfiles': gorenler, 'allowedGroups': []} if gorenler else {'mode': 'admin'}}}
    sonuc = o.hazirla('islemler', {'islemler': [
        birlik('Pars 28', k, 20, [kp, gp], 1000), birlik('Vaşak 28', k, 21, [kp], 800), birlik('Saklı 28', k, 22, [], 300),
        birlik('Karşı 28', g, 23, [gp, kp], 900), birlik('Yedek 28', k, 24, [kp], 50),
    ]})
    return dict(zip(('pars', 'vasak', 'sakli', 'karsi', 'yedek'), [x['item']['id'] for x in sonuc]), k=k, g=g, kp=kp)


def kos(o):
    o.ek_sifreler.append(SIFRE)
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    d = kur(o)
    _, delege, kayit_d = o.baglam('delege', kip='delege')
    o.giris_ham(delege, 'poyraz28', SIFRE)
    _, dusman, kayit_g = o.baglam('dusman', kip='delege')
    o.giris_ham(dusman, 'lodos28', SIFRE)
    for p in (masa, delege, dusman):
        p.evaluate(GIT_JS, [30, 22, 7])
    masa.locator(sec('sekme', ad='layers')).click()

    # 0. eski komite: masada tek satir aciklama, delegede bolum yok
    masa.locator(f'{AGAC} [data-field="tree.place"]').wait_for()
    if delege.locator(AGAC).is_visible():
        raise SenaryoHatasi('komutanlık yokken delegede bölüm çizildi / section drawn for the delegate without commands')

    # 1. Komutanlik koy: 1 pencere, 3 tik
    kapat_bildirim(masa)
    masa.locator(f'{AGAC} [data-field="tree.place"]').click()
    masa.locator(PENCERE).wait_for()
    masa.locator(ALAN.format('cmd.party')).select_option(d['k'])
    masa.locator(ALAN.format('cmd.level')).select_option('custom')
    masa.locator(ALAN.format('cmd.levelText')).fill(SEVIYE)
    masa.locator(ALAN.format('cmd.go')).click()
    masa.locator(CUBUK).wait_for()
    kutu = masa.locator(S['harita']).bounding_box()
    y = kutu['y'] + kutu['height'] * 0.25
    for i, ek in enumerate((['Shift'], ['Shift'], [])):
        for t in ek:
            masa.keyboard.down(t)
        masa.mouse.click(kutu['x'] + kutu['width'] * (0.3 + 0.12 * i), y)
        for t in ek:
            masa.keyboard.up(t)
    ortak.bekle(masa, lambda: len([x for x in masa.evaluate(KOMUTLAR_JS) if x['taraf'] == d['k']]) == 3, ne='üç komutanlık')
    masa.locator(CUBUK).wait_for(state='hidden')
    hepsi = masa.evaluate(KOMUTLAR_JS)
    if len({x['ad'] for x in hepsi}) != len(hepsi):
        raise SenaryoHatasi(f'aynı ad iki kez / a name was used twice: {hepsi}')
    ust, alt, _ = hepsi
    ortak.bekle(delege, lambda: delege.locator(f'{AGAC} .cmd-cmd').count() == 3, ne='delege üç komutanlık görür')
    if dusman.evaluate(f'(ids) => ids.filter((i) => {DEPO_JS}.view().itemsById.has(i)).length', [x['id'] for x in hepsi]):
        raise SenaryoHatasi('düşman yeni komutanlığı gördü / the enemy saw the new command')

    # 2. Birlik bagla: gercek tiklar birikir
    masa.locator(SATIR.format(ust['id'])).click()
    masa.locator('#inspector [data-field="command.attachUnits"]').click()
    masa.locator(CUBUK).wait_for()
    kapat_bildirim(masa)
    tikla(masa, d['pars'])
    tikla(masa, d['karsi'])
    ortak.bekle(masa, lambda: masa.locator(f'{CUBUK} .zm-pickbar-note').inner_text() != '', ne='yanlış taraf notu')
    tikla(masa, d['vasak'])
    tikla(masa, d['sakli'])
    ortak.bekle(masa, lambda: masa.evaluate(f'() => {DEPO_JS}.pick && {DEPO_JS}.pick.ids.length') == 3, ne='üç birlik işaretli')
    masa.locator(f'{CUBUK} [data-field="reveal.show"]').wait_for()
    masa.locator(f'{CUBUK} [data-field="attach.confirm"]').click()
    masa.locator(CUBUK).wait_for(state='hidden')

    # 3. delege: agac, secim, cizgi; salt okunur
    ortak.bekle(delege, lambda: delege.locator(SATIR.format(d['sakli'])).count() == 1, ne='delege bağlıları görür')
    delege.locator(SATIR.format(ust['id'])).click()
    ortak.bekle(delege, lambda: delege.evaluate(CIZGI_JS) == 3, ne='üç bağ çizgisi')
    delege.locator('#inspector .cmd-sec').wait_for()
    if delege.locator('#inspector .cmd-sec [data-zm-write]').count() or delege.locator(f'{AGAC} [data-zm-write]').count():
        raise SenaryoHatasi('delegede yazan düğme var / the delegate has a writing control')
    delege.locator(SATIR.format(ust['id'])).dblclick()
    if delege.evaluate(f'() => {DEPO_JS}.multi.length'):
        raise SenaryoHatasi('delegede çoklu seçim yazıldı / multi-selection was written for the delegate')

    # 4. gizli hazirlik: araya gizli komutanlik ve gizli birlik; hicbir delegeye ileti gitmez
    for p in (delege, dusman):
        p.evaluate(SAY_JS)
    ara = o.hazirla('islemler', {'islemler': [
        {'kind': 'command:create', 'reqId': 'duman28gizli', 'level': 'corps', 'title': GIZLI_KOL, 'parentId': ust['id'], 'members': [d['pars']],
         'item': {'type': 'marker', 'layerId': masa.evaluate(f"(id) => {DEPO_JS}.rawItem(id).layerId", d['pars']), 'title': GIZLI_KOL, 'icon': {'key': 'zm:hq'},
                  'factionId': d['k'], 'visibility': {'mode': 'admin'}, 'geometry': {'type': 'Point', 'coordinates': [19, 31]}}},
    ]})[0]
    ortak.bekle(masa, lambda: masa.evaluate(f'(id) => {DEPO_JS}.rawItem(id).commandId', d['pars']) == ara['id'], ne='gizli kolordu araya girdi')
    # sira isareti: ikisinin de gordugu ikonda ad degisir; yamalar sirayla geldigi icin ondan onceki her ileti sayilmistir
    o.hazirla('islemler', {'islemler': [{'kind': 'item:update', 'id': d['karsi'], 'patch': {'title': 'Karşı 28b'}}]})
    for p in (delege, dusman):
        ortak.bekle(p, lambda p=p: p.evaluate(f"(id) => ({DEPO_JS}.view().itemsById.get(id) || {{}}).title", d['karsi']) == 'Karşı 28b', ne='sıra işareti')
        if p.evaluate('() => window.__n28') != 1:
            raise SenaryoHatasi('gizli komutanlık delegeye ileti doğurdu / a hidden command sent the delegate a message')
    if delege.locator(SATIR.format(d['pars'])).count() != 1:
        raise SenaryoHatasi('gizli ara komutanlık bağı kopardı / a hidden command in between broke the link')

    # 5. dusman: hicbir yoldan sizmaz; gordugu ikon bagsiz gelir
    gizli = [SEVIYE, GIZLI_KOL, 'Saklı 28', 'Vaşak 28'] + [x['ad'] for x in hepsi] + [x['id'] for x in hepsi] + ['"commandId"', '"command"', 'intelSeed', 'forcesFor']
    bulunan = denetim.gizli_tara(kayit_g, dusman, gizli)
    if not denetim.gizli_yok_mu(bulunan):
        raise SenaryoHatasi(f'düşmana sızdı / leaked to the enemy: {bulunan}')
    if not dusman.evaluate(f'(id) => {DEPO_JS}.view().itemsById.has(id)', d['pars']):
        raise SenaryoHatasi('düşman açık ikonu görmüyor / the enemy does not see the open icon')
    if dusman.locator(AGAC).is_visible() or dusman.evaluate(f'() => ({DEPO_JS}.raw.commands || []).length') or dusman.locator('.zm-cmd-badge').count():
        raise SenaryoHatasi('düşmanda komutanlık bölümü ya da rozeti var / the enemy has a command section or badge')
    kendi = denetim.gizli_tara(kayit_d, delege, [GIZLI_KOL, '"commandId"', 'intelSeed', 'forcesFor'])
    if not denetim.gizli_yok_mu(kendi):
        raise SenaryoHatasi(f'kendi delegesine gizli hazırlık sızdı / hidden preparation leaked to its own delegate: {kendi}')

    # 6. masa: ikona cift tik hepsini secer; pencereden silme baglilari uste verir
    masa.locator(SATIR.format(ust['id'])).click()
    kapat_bildirim(masa)
    masa.evaluate(GIT_JS, [30, 22, 7])
    x, y2 = masa.evaluate(NOKTA_JS, ust['id'])
    masa.mouse.dblclick(x, y2)
    ortak.bekle(masa, lambda: masa.evaluate(f'() => {DEPO_JS}.selectedItemIds().length') == 5, ne='komutanlığın hepsi seçildi')
    # 6b. masa agacinda cift tik da hepsini secer; satir imlecin altindan kaymaz (dogrulama gecis 2, K1)
    masa.evaluate(f'() => {DEPO_JS}.select(null)')
    satir = masa.locator(SATIR.format(ust['id']))
    y0 = satir.bounding_box()['y']
    satir.dblclick()
    ortak.bekle(masa, lambda: masa.evaluate(f'() => {DEPO_JS}.selectedItemIds().length') == 5, ne='ağaçta çift tık komutanlığın hepsi')
    if abs(satir.bounding_box()['y'] - y0) > 1:
        raise SenaryoHatasi('ağaçta seçim listeyi kaydırdı / selecting in the tree scrolled the list')
    masa.locator(f'{AGAC} .cmd-row[data-id="{ust["id"]}"] .cmd-more').click()
    masa.locator(S['menu_tehlike']).wait_for()
    masa.keyboard.press('Escape')
    masa.locator(SATIR.format(ust['id'])).locator('.cmd-caret').click()
    masa.locator(SATIR.format(ara['id'])).click()
    masa.locator('#inspector .insp-actions .btn.danger').click()
    masa.locator(ALAN.format('dissolve.parent')).wait_for()
    masa.locator(ALAN.format('dissolve.go')).click()
    masa.locator(PENCERE).wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.evaluate(f'(id) => {DEPO_JS}.rawItem(id).commandId', d['pars']) == ust['id'], ne='bağlı üste geçti')

    # 7. komutanliga baglama penceresi: arama ve tek islem; delege gunceller
    # kaldirilan komutanligin satiri agactan dusunce alttaki liste yukari kayar: yerlesmeden basilan tik baska yere gidiyordu
    masa.locator(SATIR.format(ara['id'])).wait_for(state='detached')
    masa.evaluate('() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))')
    masa.locator('#layers-host .item-row[data-id="' + d['yedek'] + '"]').click()
    ortak.bekle(masa, lambda: masa.evaluate(f'() => ({DEPO_JS}.selection || {{}}).id') == d['yedek'], ne='yedek seçildi / the spare unit is selected')
    masa.locator('#inspector [data-field="command.attach"]').click()
    masa.locator(ALAN.format('attach.q')).fill('hq')
    masa.locator(ALAN.format('attach.to.' + alt['id'])).check()
    masa.locator(ALAN.format('attach.go')).click()
    masa.locator(PENCERE).wait_for(state='detached')
    ortak.bekle(delege, lambda: delege.evaluate(f"(a) => ({DEPO_JS}.raw.commands.find((c) => c.id === a[0]) || {{ units: [] }}).units.includes(a[1])", [alt['id'], d['yedek']]), ne='delege yeni bağı görür')

    # 8. telefon: delege agaci tasmaz
    delege.set_viewport_size({'width': 390, 'height': 844})
    delege.evaluate(f"() => {DEPO_JS}.emit('openLeftTab', 'layers')")
    delege.locator(SATIR.format(ust['id'])).wait_for()
    if denetim.yatay_tasma(delege) > 0:
        raise SenaryoHatasi('390 px delege ağacı yatay taşıyor / the delegate tree overflows at 390 px')


SENARYO = dict(ad='s28', baslik=('Komutanlıklar: masa, delege, düşman', 'Commands: desk, delegate, enemy'), kos=kos)
