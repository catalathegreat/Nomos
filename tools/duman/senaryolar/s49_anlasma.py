# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s49: anlasmalar ve kararlar, yaklasan isler, varis
# gunu (SPEC-v44 2.1, 2.2). Butun sayilar oyun verisidir. Yari dolu eski bir komite: iki girisli taraf (biri Dusman), girissiz milis, uc ulke
# karti, onarimda araci olan bir birlik. Olcut:
#  - ateskes uc dokunusta secilir; "Ne değişecek?" iliskiyi yazar; imza iliskiyi ve kaydi tek islemde yazar, Ctrl+Z ikisini dondurur
#  - ilgili delege okur, oteki taraf ve tel hicbir sey gormez; "Bülten yaz" kutuya koyar, gondermez; yaptirim v41 bagini kurar
#  - "Şuraya kaç günde varır?": haritaya tik, onerilen gun, hatirlatma; tarih kutusu o aralikta gunu gelenleri yazar
#  - tarih gelince bildirim; birlik kendiliginden gitmez, "Taşı" ile gider; onarim listeden yapilir; suresi dolan ateskes "Sona erdir" ile biter
#  - haberin kaynagi kartta ve sunumda; catisma haberinde gizli yer yok, masa ekler; kronolojide sinir, anlasma, secim, olay (2.3, 2.4)
#  - "Nasıl yapılır?" kartlarinin "Göster"i ilgili yeri acar; delege kendi tarafini okur, renk adi okumaz; karsilamada sifir yok (2.5)
#  - delegede yaklasan isler yok; 375 px: tasma yok, dokunma alani en az 44 px; Ingilizce pencerede Turkce kalmaz
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec
from senaryolar.s39_kurborc import telefon_denetimi, duz, ALAN, TARIH_JS
from senaryolar.s43_siyaset import ulke

SIFRE = 'Duman-49-Deneme'
PENCERE = '#modal-root .modal.cr-modal'
KUCUK = '#modal-root .modal.ag-modal'
BOLUM = '.pact-section'
ISLER = '.agenda-section'
KAYIT_JS = "() => (window.zorbyStore.raw.session.settings.pacts || []).map((p) => p.kind + (p.over ? '!' : '')).join()"
ILISKI_JS = "([a, b]) => { const r = window.zorbyStore.raw.relations; return r[a < b ? a + '|' + b : b + '|' + a] || 'neutral'; }"
BAG_JS = "() => (window.zorbyStore.raw.session.settings.ties || []).map((t) => `${t.kind}:${t.a}:${t.b}`).sort().join()"
YER_JS = "(id) => window.zorbyStore.raw.items.find((i) => i.id === id).geometry.coordinates.map((x) => Math.round(x * 10) / 10).join()"
SEC_JS = "(id) => window.zorbyStore.select({ kind: 'item', id })"
NOKTA_JS = """([lat, lng]) => { const el = document.querySelector('#map'); const m = window.zorbyMap || (window.zorbyCtx && window.zorbyCtx.map); const p = m.latLngToContainerPoint([lat, lng]); const r = el.getBoundingClientRect(); return [r.left + p.x, r.top + p.y]; }"""


def kur(o):
    d = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Türkiye', 'color': '#2563eb', 'account': {'username': 'turkiye49', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Suriye', 'color': '#16a34a', 'account': {'username': 'suriye49', 'password': SIFRE}, 'faction': {}},
        {'kind': 'faction:create', 'faction': {'name': 'Sahil Milisi', 'color': '#b45309'}},
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '2026-03-01'}}},
        {'kind': 'session:balance', 'patch': {'repairDays': 10}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Zırhlı tabur', 'category': 'tank'}},
        {'kind': 'layer:create', 'layer': {'name': 'Birlikler 49', 'visibility': {'mode': 'public'}}},
        ulke('TUR', 'TRY', 4.8e13, 8.5e7, 'moderate'), ulke('SYR', 'USD', 2.0e10, 2.2e7, 'low'), ulke('GRC', 'EUR', 2.2e11, 1.0e7, 'high'),
    ]})
    tr, sy, mil = d[0]['faction']['id'], d[1]['faction']['id'], d[2]['faction']['id']
    tip, kat = d[5]['unitType']['id'], d[6]['layer']['id']
    b = o.hazirla('islemler', {'islemler': [
        {'kind': 'faction:relations', 'set': [{'a': tr, 'b': sy, 'relation': 'hostile'}]},
        {'kind': 'gov:update', 'id': 'TUR', 'patch': {'delegation': {'profiles': [d[0]['profile']['id']], 'groups': []}}},
        {'kind': 'gov:update', 'id': 'SYR', 'patch': {'delegation': {'profiles': [d[1]['profile']['id']], 'groups': []}}},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat, 'title': '1. Zırhlı Tugay', 'icon': {'key': 'zm:armor', 'color': '#2563eb'}, 'geometry': {'type': 'Point', 'coordinates': [32.8, 39.9]},
                                         'factionId': tr, 'forces': [{'typeId': tip, 'count': 30}], 'repairs': [{'typeId': tip, 'count': 4, 'readyOn': '2026-03-05'}]}}]})
    return dict(tr=tr, sy=sy, mil=mil, birlik=b[3]['item']['id'], tip=tip, kat=kat)


def ac(sayfa, bolum, dokun=False):
    sekme = sayfa.locator(sec('sekme', ad='updates'))
    if not sayfa.locator(bolum).is_visible():
        sekme.tap() if dokun else sekme.click()
    b = sayfa.locator(bolum)
    b.wait_for()
    dugme = b.locator('.hist-toggle')
    if dugme.get_attribute('aria-expanded') != 'true':
        dugme.tap() if dokun else dugme.click()
    b.locator('.upd-fold-body').wait_for()
    return b


def bas(kap, alan, dokun=False):
    n = kap.locator(ALAN.format(alan))
    n.tap() if dokun else n.click()


def kos(o):
    o.ek_sifreler.append(SIFRE)
    k = kur(o)
    _, tr, trk = o.baglam('turkiye', kip='delege', tema='light')
    o.giris_ham(tr, 'turkiye49', SIFRE)
    _, masa, _ = o.baglam('masa', boyut=(1366, 900), tema='light')
    o.giris(masa, 'kriz_masasi')
    iliski = lambda a, b: masa.evaluate(ILISKI_JS, [k[a], k[b]])
    kayit = lambda beklenen, ne: ortak.bekle(masa, lambda: masa.evaluate(KAYIT_JS) == beklenen, ne=f'{ne}: {beklenen or "boş / empty"}')

    # 1. ateskes: tur, iki taraf, sure; imza; bildirimden bulten
    b = ac(masa, BOLUM)
    o.ekran(masa, '01-bos')
    bas(b, 'pacts.new')
    pen = masa.locator(PENCERE)
    pen.wait_for()
    o.ekran(masa, '02-pencere-bos')
    if pen.locator(ALAN.format('pact.ok')).is_enabled():
        raise SenaryoHatasi('seçim yokken Yürürlüğe koy açık / Put into force is enabled without a choice')
    bas(pen, 'pact.kind.ceasefire')
    bas(pen, f'pact.sides.{k["tr"]}')
    bas(pen, f'pact.sides.{k["sy"]}')
    ortak.bekle(masa, lambda: 'Düşman → Ateşkes' in duz(pen.locator('.pact-lines').text_content()), ne='ne değişecek / what will change')
    bas(pen, 'pact.end.month')
    pen.locator(ALAN.format('pact.text')).fill('Cenevre görüşmeleri sürerken silahlar susar.')
    o.ekran(masa, '03-ateskes')
    bas(pen, 'pact.ok')
    pen.wait_for(state='detached')
    kayit('ceasefire', 'ateşkes yazıldı / the ceasefire is recorded')
    if iliski('tr', 'sy') != 'ceasefire':
        raise SenaryoHatasi('ilişki aynı işlemde değişmedi / the relation did not change in the same step')
    b.locator('.pact-card').wait_for()
    o.ekran(masa, '04-kart')
    masa.locator('.toast', has_text='Ateşkes yürürlükte').locator('.toast-action').click()
    ortak.bekle(masa, lambda: all(x in masa.locator(S['bulten_metni']).input_value() for x in ('Ateşkes ilan edildi: Türkiye, Suriye.', '\n\nA ceasefire has been declared: ', '\n\nCenevre')), ne='bülten kutusunda metin / text in the bulletin box')
    if masa.evaluate("() => (window.zorbyStore.raw.bulletins || []).some((x) => /Ateşkes ilan/.test(x.text))"):
        raise SenaryoHatasi('bülten kendiliğinden gitti / the bulletin was sent on its own')
    ortak.bekle(masa, lambda: masa.evaluate("() => document.activeElement.tagName") == 'TEXTAREA', ne='odak bülten kutusunda / focus in the bulletin box')
    masa.locator(S['bulten_metni']).fill('')
    masa.evaluate("() => document.activeElement.blur()")
    masa.keyboard.press('Control+z')
    kayit('', 'geri al kaydı kaldırdı / undo removed the record')
    if iliski('tr', 'sy') != 'hostile':
        raise SenaryoHatasi('geri al ilişkiyi döndürmedi / undo did not restore the relation')
    masa.locator('#undo-bar .undo-redo').click()
    kayit('ceasefire', 'ileri al / redo')

    # 2. ilgili delege okur; delegede dugme ve yaklasan isler yok
    db = tr.locator(BOLUM)
    ac(tr, BOLUM)
    ortak.bekle(tr, lambda: 'Türkiye, Suriye' in duz(db.text_content()) and 'Cenevre' in db.text_content(), ne='ilgili delege okur / the delegate concerned reads it')
    if tr.locator(f'{BOLUM} .pact-btns, {BOLUM} .cr-start, {ISLER}').count() or 'görür' in db.text_content():
        raise SenaryoHatasi('delegede masa düğmesi ya da görünürlük yazısı var / the delegate sees desk controls')
    o.ekran(tr, '05-delege')

    # 3. yaptirim: ulkeler, v41 bagi; yalniz masa gorur
    bas(b, 'pacts.new')
    bas(pen, 'pact.kind.sanction')
    bas(pen, 'pact.sides.GRC')
    bas(pen, 'pact.targets.SYR')
    bas(pen, 'pact.see.admin')
    ortak.bekle(masa, lambda: 'Yunanistan, Suriye ülkesine yaptırım uygular' in duz(pen.locator('.pact-lines').text_content()), ne='yaptırım satırı / the sanction line')
    o.ekran(masa, '06-yaptirim')
    bas(pen, 'pact.ok')
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.evaluate(BAG_JS) == 'sanction:GRC:SYR', ne='yaptırım bağı / the sanction tie')

    # iliski elle degisirse kart soyler; geri al ikisini de dondurur
    masa.evaluate("([a, b]) => import('/js/api.js').then((m) => m.op('faction:relations', { set: [{ a, b, relation: 'hostile' }] }))", [k['tr'], k['sy']])
    uyari = b.locator('.pact-card[data-kind="ceasefire"] .cr-note.warn')
    uyari.wait_for()
    masa.locator(S['geri_al']).click()
    uyari.wait_for(state='detached')

    # 4. birlik kac gunde varir: haritaya tik, oneri, hatirlatma
    masa.evaluate(SEC_JS, k['birlik'])
    masa.locator('#inspector [data-field="unit-march"]').wait_for()
    o.ekran(masa, '07-birlik-paneli')
    masa.locator('#inspector [data-field="unit-march"]').click()
    masa.locator('.zm-pickbar').wait_for()
    o.ekran(masa, '08-yer-sec')
    kutu = masa.locator(S['harita']).bounding_box()
    masa.evaluate("() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove())")
    masa.mouse.click(kutu['x'] + kutu['width'] * 0.45, kutu['y'] + kutu['height'] * 0.62)
    kp = masa.locator(KUCUK)
    kp.wait_for()
    metin = duz(kp.inner_text())
    if 'en yavaş birlik Tank, günde 60 km' not in metin:
        raise SenaryoHatasi(f'öneri yazmıyor / the suggestion is missing: {metin}')
    for _ in range(200):  # onerilen gun ne olursa olsun varis 3 gune indirilir
        if duz(kp.locator('.march-days').text_content()) == '3 gün':
            break
        bas(kp, 'march.less' if int(duz(kp.locator('.march-days').text_content()).split()[0].replace('.', '')) > 3 else 'march.more')
    o.ekran(masa, '09-kac-gun')
    bas(kp, 'march.ok')
    kp.wait_for(state='detached')
    yer = masa.evaluate(YER_JS, k['birlik'])
    isler = ac(masa, ISLER)
    sira = masa.evaluate("() => [...document.querySelectorAll('#panel-updates .pact-section, #panel-updates .agenda-section, #panel-updates .wld-section')].map((x) => x.className.match(/pact|agenda|wld/)[0])")
    if sira != ['pact', 'agenda', 'wld']:
        raise SenaryoHatasi(f'masada bölümlerin sırası / order of the sections at the desk: {sira}')
    bas(isler, 'agenda.new')
    kp.wait_for()
    kp.locator(ALAN.format('agenda.text')).fill('BM toplantısı')
    o.ekran(masa, '10-hatirlatma')
    bas(kp, 'agenda.ok')
    kp.wait_for(state='detached')
    ortak.bekle(masa, lambda: isler.locator('.ag-row').count() == 4, ne='dört iş / four tasks')
    isler.scroll_into_view_if_needed()
    o.ekran(masa, '11-isler')

    # 5. tarih kutusu araliktakileri yazar; bir hafta ilerler: bildirim, birlik yerinde, Tasi, Onar
    masa.locator('.zm-gamedate').first.click()
    masa.locator('.ag-due').wait_for()
    if masa.locator('.ag-due-row').count() != 4:
        raise SenaryoHatasi('tarih kutusu dört işi yazmıyor / the date box does not list the four tasks')
    o.ekran(masa, '12-tarih-kutusu')
    masa.keyboard.press('Escape')
    # Gecmis > "Tarihi ilerlet…" penceresi de yazilan gun sayisina kadar olanlari yazar
    masa.evaluate("() => import('/js/roundend.js').then((m) => { m.openRoundEnd(); })")
    ilerlet = masa.locator('#modal-root .re-body')
    ilerlet.wait_for()
    if ilerlet.locator('.ag-due').count():
        raise SenaryoHatasi('bir günde iş yokken liste yazıyor / the list shows although nothing is due within a day')
    ortak.bekle(masa, lambda: masa.evaluate("() => document.activeElement.classList.contains('re-name')"), ne='ilk odak ad kutusunda / first focus on the name box')
    ilerlet.locator('.re-days').fill('5')
    ortak.bekle(masa, lambda: ilerlet.locator('.ag-due-row').count() == 2, ne='beş günde iki iş / two tasks within five days')
    o.ekran(masa, '12b-tarihi-ilerlet')
    masa.keyboard.press('Escape')
    ilerlet.wait_for(state='detached')
    masa.locator('.zm-gamedate').first.click()
    masa.locator('.zm-gd-step[data-step="week"]').click()
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-03-08', ne='oyun tarihi +1 hafta / the game date moved one week')
    masa.keyboard.press('Escape')
    bildirim = masa.locator('.toast', has_text='3 işin günü geldi')
    bildirim.wait_for()
    if masa.evaluate(YER_JS, k['birlik']) != yer:
        raise SenaryoHatasi('birlik kendiliğinden gitti / the unit moved on its own')
    o.ekran(masa, '13-gunu-geldi')
    bildirim.locator('.toast-action').click()
    isler.locator('[data-kind="move"] .btn.primary').click()
    ortak.bekle(masa, lambda: masa.evaluate(YER_JS, k['birlik']) != yer, ne='birlik taşındı / the unit moved')
    isler.locator('[data-kind="repair"] .btn.primary').click()
    ortak.bekle(masa, lambda: masa.evaluate("(id) => window.zorbyStore.raw.items.find((i) => i.id === id).forces[0].count", k['birlik']) == 34, ne='araçlar döndü / the vehicles are back')
    isler.locator('[data-kind="note"] .btn.primary').click()
    ortak.bekle(masa, lambda: isler.locator('.ag-row').count() == 1, ne='yalnız ateşkes kaldı / only the ceasefire is left')

    # 6. ateskesin suresi dolar: kendiliginden bitmez; uzat ve sona erdir
    masa.locator('.zm-gamedate').first.click()
    masa.locator('.zm-gd-step[data-step="month"]').click()
    ortak.bekle(masa, lambda: masa.evaluate(TARIH_JS) == '2026-04-08', ne='oyun tarihi +1 ay / the game date moved one month')
    masa.keyboard.press('Escape')
    kart = b.locator('.pact-card[data-kind="ceasefire"]')
    ortak.bekle(masa, lambda: 'Süresi doldu' in kart.text_content(), ne='süresi doldu / expired')
    kayit('ceasefire,sanction', 'kendiliğinden bitmez / it does not end on its own')
    b.scroll_into_view_if_needed()
    o.ekran(masa, '14-suresi-doldu')
    if b.locator('.pane-title').evaluate('(n) => n.scrollWidth > n.clientWidth + 1'):
        raise SenaryoHatasi('süre uyarısı bölüm başlığını kesiyor / the expiry note cuts the section title')
    kart.get_by_role('button', name='Uzat').click()
    pen.wait_for()
    o.ekran(masa, '15-uzat')
    bas(pen, 'pact.end.week')
    bas(pen, 'pact.ok')
    pen.wait_for(state='detached')
    ortak.bekle(masa, lambda: 'bitiş 15/04/2026' in kart.text_content(), ne='uzadı / extended')
    kart.get_by_role('button', name='Sona erdir').click()
    kp.wait_for()
    if 'Ateşkes → Düşman' not in duz(kp.inner_text()):
        raise SenaryoHatasi('bitince ne değişeceği yazmıyor / it does not say what changes at the end')
    o.ekran(masa, '16-sona-erdir')
    bas(kp, 'pact.end.ok')
    kp.wait_for(state='detached')
    kayit('ceasefire!,sanction', 'ateşkes bitti / the ceasefire ended')
    if iliski('tr', 'sy') != 'hostile':
        raise SenaryoHatasi('ateşkes bitince ilişki dönmedi / the relation did not change back')
    bas(b, 'pacts.over')
    b.locator('.pact-card.over').wait_for()
    o.ekran(masa, '17-sona-erenler')
    ortak.bekle(tr, lambda: 'Sona erenler (1)' in db.text_content(), ne='delege bittiğini görür / the delegate sees it ended')
    if any('"agenda"' in c or '"kind":"sanction","sides"' in c for c in trk.cerceve) or tr.evaluate("() => JSON.stringify(window.zorbyStore.raw).includes('\"agenda\"')"):
        raise SenaryoHatasi('masanın listesi delegeye gitti / the desk list reached the delegate')

    haber(o, k, masa, tr)
    yardim(o, k, masa, tr)
    telefon(o, k)


BASLIK_JS = "() => { const n = document.querySelector('.present-card-kicker'); return n ? n.textContent : ''; }"


def haber(o, k, masa, tr):
    """SPEC-v44 2.3, 2.4: haberin kaynagi kartta ve sunumda; catisma haberinde yer; kronolojide anlasma, secim, sinir ve olay."""
    masa.locator(sec('sekme', ad='updates')).click()
    tr.locator(sec('sekme', ad='updates')).click()
    kutu = masa.locator('.upd-composer')
    kutu.locator('.upd-text').click()
    yonga = kutu.locator('.upd-source [data-source="press"]')
    if kutu.locator('.upd-source [aria-pressed="true"]').count():
        raise SenaryoHatasi('kaynak hazır seçili geliyor / a source is preselected')
    kutu.locator('.upd-text').fill('Cenevre görüşmelerinde ilerleme sağlandı.')
    yonga.click()
    kutu.locator('.upd-vis select').first.select_option('public')
    o.ekran(masa, '18-kaynak')
    kutu.locator('.upd-submit').click()
    for s, ne in ((masa, 'masa / desk'), (tr, 'delege / delegate')):
        s.locator('.upd-src.src-press', has_text='Gazete haberi').wait_for()
    masa.evaluate("() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove())")
    masa.evaluate("() => { window.zorbyStore.setPresenting(true); }")
    ortak.bekle(masa, lambda: masa.evaluate(BASLIK_JS) == 'Gazete haberi', ne='sunum kartının başlığı / title of the presentation card')
    o.ekran(masa, '18b-sunum')
    masa.evaluate("() => { window.zorbyStore.setPresenting(false); }")
    # gozuyle bak: ayni suzgec (ulke kartli komitede gorunum kurulurken dongu olmamali)
    masa.evaluate("() => { const s = window.zorbyStore; s.setViewAs(s.raw.profiles.find((p) => p.username === 'turkiye49').id); }")
    masa.locator('.upd-src.src-press').wait_for()
    masa.evaluate("() => { window.zorbyStore.setViewAs(null); }")

    # catisma haberi: savunanin yeri herkese acik degil, yer adi metne girmez; masa dugmeyle ekler
    d = o.hazirla('islemler', {'islemler': [
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': k['kat'], 'title': 'Sınır Muhafızı', 'icon': {'key': 'zm:infantry', 'color': '#16a34a'}, 'geometry': {'type': 'Point', 'coordinates': [38.6, 34.6]},
                                         'factionId': k['sy'], 'forces': [{'typeId': k['tip'], 'count': 12}], 'visibility': {'mode': 'admin'}}},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': k['kat'], 'title': '2. Zırhlı Tugay', 'icon': {'key': 'zm:armor', 'color': '#2563eb'}, 'geometry': {'type': 'Point', 'coordinates': [38.6, 34.64]},
                                         'factionId': k['tr'], 'forces': [{'typeId': k['tip'], 'count': 30}]}}]})
    rapor = o.hazirla('islemler', {'islemler': [{'kind': 'battle:simulate', 'sideA': [d[1]['item']['id']], 'sideB': [d[0]['item']['id']], 'rounds': 2, 'seed': 3, 'force': True}]})[0]['battle']
    masa.evaluate("(id) => import('/js/battle.js').then((m) => { m.openReport(id); })", rapor['id'])
    yer = masa.locator(ALAN.format('news.place'))
    metin = masa.locator('.rep-news-text')
    yer.scroll_into_view_if_needed()
    ad_ = rapor['news']['near']['tr']
    if ad_ in metin.text_content():
        raise SenaryoHatasi(f'gizli yer metinde / the hidden place is in the text: {ad_}')
    o.ekran(masa, '18c-rapor-yeri')
    yer.click()
    ortak.bekle(masa, lambda: f'Yer: {ad_} yakınları.' in metin.text_content(), ne='masa yeri ekledi / the desk added the place')
    masa.keyboard.press('Escape')

    # kronoloji: iki kip
    o.hazirla('islemler', {'islemler': [
        {'kind': 'gov:update', 'id': 'TUR', 'patch': {'parties': [{'name': 'Gül Partisi', 'inGov': True}]}},
        {'kind': 'gov:politics', 'id': 'TUR', 'event': 'election'},
        {'kind': 'gov:crisis', 'start': [{'kind': 'oil', 'size': 2, 'targets': ['GRC']}]},
        {'kind': 'country:batch', 'title': 'Sınır', 'steps': [{'kind': 'country:update', 'code': 'SYR', 'patch': {'visibility': {'mode': 'public'}, 'geometry': {'type': 'Polygon', 'coordinates': [[[36, 33], [41, 33], [41, 36.9], [36, 36.9], [36, 33]]]}}}]}]})
    cek = lambda kip: masa.evaluate("(kip) => import('/js/api.js').then((m) => fetch(`/api/sessions/${window.zorbyStore.raw.session.id}/chronicle?scope=${kip}&media=0&lang=tr`, { headers: { Authorization: `Bearer ${m.loadAuth().token}` } }).then((r) => r.text()))", kip)
    acik, arsiv = cek('public'), cek('all')
    for parca in ('Ateşkes', 'Yaptırım', 'Petrol şoku', 'Seçim: hükümette Gül Partisi', 'Sınırlar değişti', 'Sona erdi: ', 'Gazete haberi'):
        if parca not in arsiv:
            raise SenaryoHatasi(f'arşivde yok / missing from the archive: {parca}')
    for parca in ('Yaptırım', 'Ateşkes', 'Petrol şoku'):
        if parca in acik:
            raise SenaryoHatasi(f'herkese açık kronolojide gizli satır / a hidden row in the public chronicle: {parca}')
    if 'Sınırlar değişti' not in acik or 'Gazete haberi' not in acik:
        raise SenaryoHatasi('herkese açık kronoloji eksik / the public chronicle is incomplete')
    _, bos, _ = o.baglam('kronoloji', boyut=(1366, 900), tema='light')
    bos.set_content(arsiv)
    o.ekran(bos, '18d-kronoloji')


def ac_menu(s, satir, dokun=False):
    d = s.locator(S['kullanici_dugmesi'])
    d.tap() if dokun else d.click()
    n = s.locator(S['menu']).get_by_role('menuitem', name=satir)
    n.tap() if dokun else n.click()


def yardim(o, k, masa, tr):
    """SPEC-v44 2.5: "Nasıl yapılır?" kartlari ve "Göster"; delege kendi tarafini okur, renk adi okumaz; karsilama penceresi."""
    hw = '#modal-root .modal.hw-modal'
    beklenen = {'countries': '#modal-root .gsm-modal, #modal-root .modal', 'party': '[data-field="act.addProfile"].hw-here', 'unit': '[data-tool="marker"].active, [data-tool="marker"][aria-pressed="true"]', 'land': '.tool-btn[data-tool="borders"].hw-here',
                'battle': '#panel-war .btn.primary.hw-here', 'news': '.upd-text.hw-here', 'date': '#modal-root .re-body', 'pact': PENCERE,
                'layers': '#layers-host .layer-grip.hw-here', 'save': '#panel-log .hw-here'}
    for i, (anahtar, yer) in enumerate(beklenen.items()):
        ac_menu(masa, 'Nasıl yapılır?')
        p = masa.locator(hw)
        p.wait_for()
        if not i:
            if p.locator('.hw-card').count() != 10 or p.locator('.hw-steps li').count() != 30:
                raise SenaryoHatasi('masada on kart, üçer adım yok / the desk does not have ten cards with three steps')
            o.ekran(masa, '19-nasil-yapilir')
        p.locator(f'[data-howto="{anahtar}"] .hw-show').click()
        p.wait_for(state='detached')
        masa.locator(yer).first.wait_for()
        if anahtar in ('party', 'save', 'countries'):
            o.ekran(masa, f'19b-goster-{anahtar}')
        masa.keyboard.press('Escape')
        masa.keyboard.press('Escape')
        ortak.bekle(masa, lambda: not masa.locator('.modal-backdrop').count(), ne='pencere kapandı / the window closed')

    # delege: kendi birligi, oteki taraf, lejant
    d = o.hazirla('islemler', {'islemler': [
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': k['kat'], 'title': 'Milis Noktası', 'icon': {'key': 'zm:infantry', 'color': '#b45309'}, 'geometry': {'type': 'Point', 'coordinates': [36.2, 36.2]}, 'factionId': k['mil']}}]})
    milis = d[0]['item']['id']
    panel = tr.locator('#inspector')
    ortak.bekle(tr, lambda: tr.evaluate("(id) => window.zorbyStore.raw.items.some((i) => i.id === id)", milis), ne='milis delegede görünür / the militia is visible')
    tr.evaluate(SEC_JS, k['birlik'])
    ortak.bekle(tr, lambda: 'Türkiye (siz)' in panel.inner_text(), ne='kendi birliğinde taraf adı / own party name on the unit')
    o.ekran(tr, '19c-kendi-birligi')
    tr.evaluate(SEC_JS, milis)
    ortak.bekle(tr, lambda: 'Milis Noktası' in panel.inner_text(), ne='milis paneli / militia panel')
    metin = panel.inner_text()
    if 'Sahil Milisi' in metin or any(r in metin for r in ('Kahverengi', 'Turuncu', 'Sarı')):
        raise SenaryoHatasi(f'lejant kapalıyken taraf ya da renk adı yazıyor / a party or color name shows while the legend is off: {metin}')
    o.hazirla('islemler', {'islemler': [{'kind': 'party:legend', 'factionId': k['mil'], 'on': True}]})
    tr.evaluate(SEC_JS, k['birlik'])
    tr.evaluate(SEC_JS, milis)
    ortak.bekle(tr, lambda: 'Sahil Milisi' in panel.inner_text(), ne='lejantta açık tarafın adı / the name of a party in the legend')
    o.ekran(tr, '19d-lejantli')
    tr.keyboard.press('Escape')

    # karsilama penceresi: sifir yok, Ülkem ve Dünya
    ac_menu(tr, ad('ben_kimim'))
    p = tr.locator('#modal-root .whoami-modal')
    p.wait_for()
    import re
    if re.search(r'(^|\s)0 ', p.inner_text()):
        raise SenaryoHatasi('karşılama penceresi sıfır yazıyor / the welcome window shows zeros')
    o.ekran(tr, '19e-karsilama')
    p.get_by_role('button', name='Dünya').click()
    tr.locator('.wld-section .hist-toggle[aria-expanded="true"]').wait_for()
    ac_menu(tr, ad('ben_kimim'))
    p.get_by_role('button', name='Ülkem').click()
    tr.locator('#modal-root .modal', has_text='Türkiye').first.wait_for()
    o.ekran(tr, '19f-ulkem')
    tr.keyboard.press('Escape')
    ac_menu(tr, 'Nasıl yapılır?')
    tr.locator(hw).wait_for()
    if tr.locator(f'{hw} .hw-card').count() != 4:
        raise SenaryoHatasi('delegede dört kart yok / the delegate does not have four cards')
    o.ekran(tr, '19g-delege-yardim')
    tr.locator(f'{hw} [data-howto="map"] .hw-show').click()
    tr.locator('.zm-legend .hw-here').wait_for()


def telefon(o, k):
    """7. 375 px dokunmatik. 8. Ingilizce pencere. 9. oteki taraf hicbir sey gormez."""
    o.hazirla('islemler', {'islemler': [
        {'kind': 'agenda:add', 'date': '2026-04-09', 'text': 'Basın açıklaması'},
        {'kind': 'pact:sign', 'type': 'resolution', 'sides': [], 'text': 'Karar 2026/1: görüşmeler 48 saat içinde başlar.', 'visibility': {'mode': 'admin'}, 'end': '2026-05-01'}]})
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', tema='light', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    tel.evaluate("() => window.zorbyStore.emit('openLeftTab', 'updates')")
    b = ac(tel, BOLUM, dokun=True)
    isler = ac(tel, ISLER, dokun=True)
    ortak.kararli(tel, lambda: b.evaluate('(n) => `${Math.round(n.getBoundingClientRect().left)}`'), ne='çekmece yerleşti / the drawer settled')
    b.scroll_into_view_if_needed()
    o.ekran(tel, '20-telefon-bolum')
    telefon_denetimi(tel, BOLUM + ' .upd-fold-body', 'anlaşmalar')
    telefon_denetimi(tel, ISLER + ' .upd-fold-body', 'yaklaşan işler')
    isler.scroll_into_view_if_needed()
    o.ekran(tel, '21-telefon-isler')
    bas(b, 'pacts.new', dokun=True)
    pen = tel.locator(PENCERE)
    pen.wait_for()
    bas(pen, 'pact.kind.alliance', dokun=True)
    bas(pen, f'pact.sides.{k["sy"]}', dokun=True)
    bas(pen, f'pact.sides.{k["mil"]}', dokun=True)
    telefon_denetimi(tel, PENCERE, 'anlaşma penceresi')
    o.ekran(tel, '22-telefon-pencere')
    pen.locator('.modal-body').evaluate('(n) => { n.scrollTop = n.scrollHeight; }')
    o.ekran(tel, '23-telefon-pencere-alt')
    bas(pen, 'pact.ok', dokun=True)
    pen.wait_for(state='detached')
    ortak.bekle(tel, lambda: tel.evaluate(ILISKI_JS, [k['sy'], k['mil']]) == 'ally', ne='ittifak telefondan / the alliance from the phone')

    kutu = tel.locator('.upd-composer')
    kutu.locator('.upd-text').tap()
    kutu.locator('.upd-source').wait_for()
    telefon_denetimi(tel, '.upd-source', 'kaynak yongaları')
    tel.evaluate("() => document.querySelectorAll('#toast-root .toast').forEach((n) => n.remove())")
    kutu.locator('.upd-source').scroll_into_view_if_needed()
    o.ekran(tel, '24-telefon-kaynak')
    tel.evaluate("() => import('/js/howto.js').then((m) => { m.openHowTo(); })")
    tel.locator('#modal-root .modal.hw-modal').wait_for()
    telefon_denetimi(tel, '#modal-root .modal.hw-modal', 'nasıl yapılır')
    o.ekran(tel, '25-telefon-yardim')
    tel.keyboard.press('Escape')

    _, en, _ = o.baglam('masa-en', dil='en', tema='dark', boyut=(1366, 900))
    o.giris(en, 'kriz_masasi')
    b = ac(en, BOLUM)
    ac(en, ISLER)
    bas(b, 'pacts.new')
    pen = en.locator(PENCERE)
    bas(pen, 'pact.kind.trade')
    bas(pen, 'pact.sides.GRC')
    bas(pen, 'pact.sides.TUR')
    o.ekran(en, '30-en-pencere')
    metin = duz(pen.inner_text()) + duz(en.locator(BOLUM).inner_text()) + duz(en.locator(ISLER).inner_text())
    for kalinti in ('Anlaşma', 'ülke', 'taraf', 'gün', 'Yürürlüğe', 'Süresiz'):
        if kalinti in metin:
            raise SenaryoHatasi(f'İngilizce ekranda Türkçe metin / Turkish text on the English screen: {kalinti}')
    en.keyboard.press('Escape')
    en.evaluate("() => import('/js/howto.js').then((m) => { m.openHowTo(); })")
    hw = en.locator('#modal-root .modal.hw-modal')
    hw.wait_for()
    o.ekran(en, '30b-en-yardim')
    metin = hw.inner_text()
    for kalinti in ('Göster', 'ülke', 'taraf', 'Nasıl', 'seçin'):
        if kalinti in metin:
            raise SenaryoHatasi(f'İngilizce yardımda Türkçe metin / Turkish text in the English help: {kalinti}')
    en.keyboard.press('Escape')
    # oyun tarihi olmayan komite: gun secilemez, nedeni yazar; anlasma suresiz yazilir
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'gameDate': ''}}}]})
    bas(en.locator(ISLER), 'agenda.new')
    kp = en.locator(KUCUK)
    kp.wait_for()
    if kp.locator(ALAN.format('agenda.ok')).is_enabled() or 'enter the game date first' not in kp.inner_text():
        raise SenaryoHatasi('tarih yokken hatırlatma eklenebiliyor / a reminder can be added without a date')
    o.ekran(en, '32-tarihsiz')
    en.keyboard.press('Escape')
    kp.wait_for(state='detached')
    bas(b, 'pacts.new')
    bas(pen, 'pact.kind.resolution')
    o.ekran(en, '33-tarihsiz-karar')
    en.keyboard.press('Escape')

    _, sy, syk = o.baglam('suriye', kip='delege', tema='light')
    o.giris_ham(sy, 'suriye49', SIFRE)
    sy.locator(sec('sekme', ad='updates')).click()
    ortak.bekle(sy, lambda: sy.locator(f'{BOLUM} .pact-card').count() == 1, ne='Suriye yalnız ittifakı görür / Syria sees only the alliance')
    if any('Karar 2026' in c or '"agenda"' in c or 'Basın açıklaması' in c for c in syk.cerceve):
        raise SenaryoHatasi('yalnız masanın gördüğü karar delegeye gitti / a desk-only decision reached the delegate')
    o.ekran(sy, '31-suriye')


SENARYO = dict(ad='s49', baslik=('Anlaşmalar ve yaklaşan işler', 'Agreements and upcoming tasks'), kos=kos)
