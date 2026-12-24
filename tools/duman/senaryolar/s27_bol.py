# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s27: birligi bol, geri birlestir, toplu sec
# (docs/SPEC-v25.md 3, 4, 7.1, 7.2, 7.5, 7.6). Sayilar soyut oyun puanidir.
#  - 10.000 piyadelik birlik Ozellikler'den bolunur: 10 esit, "Birini ayır" ile biri 2.500; onizleme toplami tutar; Böl tek islem:
#    ana ikon komutanlik olur ve secilir, 10 parca ona bagli, toplam 10.000
#  - Ctrl+Z tek adimda geri alir, Ctrl+Y parcalari geri getirir
#  - ana ikon ve parcalar listeden coklu secilir, panelin ozeti 10.000 yazar; "Birleştir" penceresinde "Komutanlık kalksın" ile ilk hal
#  - "Çoklu seç" cubugu: gorunen birlikleri sec, Tarafın hepsi, Temizle (kip acik kalir)
#  - parcalarin adi oteki delegenin cercevelerine hic girmez (katman yalniz masada)
#  - telefonda (375x812, SPEC-v28 8.4) bolme penceresi yana tasmaz, alt dugmeler gorunur ve 44 px
#  SPEC-v28: "Kac parca?" yazildikca plan kurulur, "Birini ayir" Ozel plan kipinde; pencere acikken haritada hayalet parcalar,
#  kapaninca iz yok; "Komutanlik kalksin" ikinci katta; Shift+D ikiye boler (iki ikon), bildirimdeki "Geri al" geri alir;
#  1366x768'de birinci kat (Esit kipi, demo B Ordusu) kaydirmasiz sigar (8.4)
#  v28 gecis 2 (K3): telefonda penceredeki BUTUN gorunen dugmeler (Degistir ozetleri ve x dahil) 44 px
import os

import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

BIRLIK = '7. Duman Tümeni'
TUR_JS = "() => (window.zorbyStore.raw.unitTypes || []).find((u) => u.category === 'infantry').id"
TARAF_JS = "() => window.zorbyStore.raw.factions.map((f) => ({ id: f.id, name: f.name }))"
DURUM_JS = """(b) => { const r = window.zorbyStore.raw; const n = (it) => (it.forces || []).reduce((a, x) => a + x.count, 0);
  const main = r.items.find((i) => i.title === b);
  if (!main) return null;
  const parca = r.items.filter((i) => i.commandId === main.id);
  return { id: main.id, komutanlik: main.command ? main.command.level : null, ana: n(main), parca: parca.map((i) => i.id),
    boylar: parca.map(n).sort((x, y) => y - x), toplam: n(main) + parca.reduce((a, i) => a + n(i), 0), secim: window.zorbyStore.selectedItemIds() }; }"""
TASMA_JS = """() => { const m = document.querySelector('#modal-root .modal'); const b = m.querySelector('.modal-body');
  const alt = m.querySelector('.modal-foot').getBoundingClientRect();
  const kucuk = [...m.querySelectorAll('.btn, .icon-btn, .zm-seg-opt')].filter((x) => x.getClientRects().length && x.getBoundingClientRect().height < 43.5)
    .map((x) => `${x.className} ${Math.round(x.getBoundingClientRect().height)}`);
  return { belge: document.documentElement.scrollWidth - window.innerWidth, govde: b.scrollWidth - b.clientWidth, alt: Math.round(alt.bottom) - window.innerHeight, kucuk }; }"""


# 8.4: birinci katin alti pencere govdesinin gorunen alaninda mi (kaydirmasiz)
SIGAR_JS = """() => { const m = document.querySelector('#modal-root .modal'); const b = m.querySelector('.modal-body');
  const f = m.querySelector('.zm-split-first'); const bb = b.getBoundingClientRect(); const fb = f.getBoundingClientRect();
  return { tasma: Math.round(fb.bottom - bb.bottom), kayma: b.scrollTop, belge: document.documentElement.scrollWidth - window.innerWidth,
    genislik: Math.round(m.getBoundingClientRect().width) }; }"""
HAYALET_JS = "() => document.querySelectorAll('#map .zm-ghost').length"
# 1.4: hayalet isaretler pencerenin solunda, haritanin gorunen yerinde mi; pencere acilis canlandirmasi bitti mi
HAYALET_YER_JS = """() => { const m = document.querySelector('#modal-root .modal'); const sol = m.getBoundingClientRect().left;
  const g = [...document.querySelectorAll('#map .zm-ghost, #map .zm-ghost-ring')].map((n) => n.getBoundingClientRect());
  return { n: g.length, ortulen: g.filter((r) => r.right > sol || r.left < 0 || r.top < 0 || r.bottom > window.innerHeight).length,
    x: g.map((r) => Math.round(r.left)).join(','), anim: m.getAnimations ? m.getAnimations().filter((a) => a.playState === 'running').length : 0 }; }"""


def foto(sayfa, ad_):
    """ZORBY_DUMAN_FOTO verilmisse pencerenin ekran goruntusu (rapor icin); verilmemisse bir sey yapmaz."""
    klasor = os.environ.get('ZORBY_DUMAN_FOTO', '').strip()
    if klasor:
        sayfa.screenshot(path=os.path.join(klasor, f'kol-a-{ad_}.png'))


def bolum_ac(p, bolum):
    d = p.locator(sec('pencere_bolum', bolum=bolum))
    if not d.evaluate('(n) => n.open'):
        d.locator('summary').click()


def durum(masa, kosul, ne):
    return ortak.bekle(masa, lambda: (lambda d: d if d and kosul(d) else None)(masa.evaluate(DURUM_JS, BIRLIK)), ne=ne)


def bildirimleri_kapat(p):
    for x in p.locator(S['bildirim_kapat']).all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001 bildirim kendiliginden kapandi
            pass


def satir(masa, kimlik):
    return masa.locator(sec('oge_satiri_id', id=kimlik))


def kos(o):
    _, masa, _ = o.baglam('masa', boyut=(1440, 900))
    o.giris(masa, 'kriz_masasi')
    _, d2, k2 = o.baglam('karsi')
    o.giris(d2, 'karsi_komite')
    taraf = masa.evaluate(TARAF_JS)[0]
    hz = o.hazirla('islemler', {'islemler': [{'kind': 'layer:create', 'layer': {'name': 'Duman bölme', 'visibility': {'mode': 'admin'}}}]})
    katman = hz[0]['layer']['id']
    o.hazirla('islemler', {'islemler': [{'kind': 'item:create', 'item': {
        'type': 'marker', 'layerId': katman, 'title': BIRLIK, 'factionId': taraf['id'], 'icon': {'key': 'zm:infantry', 'echelon': 'division'},
        'geometry': {'type': 'Point', 'coordinates': [35.4, 33.4]}, 'forces': [{'typeId': masa.evaluate(TUR_JS), 'count': 10000}]}}]})
    d = durum(masa, lambda x: x['ana'] == 10000, 'birlik geldi / unit arrived')
    bildirimleri_kapat(masa)

    # Bol: 10 esit, biri ozel
    satir(masa, d['id']).click()
    masa.locator(S['birlik_bol']).click()
    p = masa.locator(S['bolme_penceresi'])
    p.wait_for()
    ortak.bekle(masa, lambda: masa.evaluate(HAYALET_JS) == 2, ne='hayalet iki parça / ghost two parts')
    p.locator(S['bol_esit']).fill('10')
    ortak.bekle(masa, lambda: masa.evaluate(HAYALET_JS) == 10, ne='hayalet on parça / ghost ten parts')
    p.locator(sec('bol_kip', kip='custom')).check()
    p.locator(S['bol_ayir']).first.click()
    deger = p.locator(sec('bol_alan', satir=1, alan='value'))
    ortak.bekle(masa, lambda: deger.evaluate('(n) => document.activeElement === n'), ne='odak yeni satırın değerinde / focus on the new value')
    deger.fill('2500')
    ortak.bekle(masa, lambda: '10.000 = 10.000' in p.locator(S['bol_toplam']).inner_text(), ne='önizleme toplamı / preview total')
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.evaluate(HAYALET_JS) == 0, ne='hayalet kalktı / ghost removed')
    d = durum(masa, lambda x: len(x['parca']) == 10, 'bölündü / split')
    if d['boylar'][0] != 2500 or d['toplam'] != 10000 or d['ana'] != 0 or d['komutanlik'] != 'division' or d['secim'] != [d['id']]:
        raise SenaryoHatasi(f'bölme / split: {d}')

    # Geri al ve ileri al: tek adim
    masa.locator(S['harita']).focus()
    masa.keyboard.press('Control+z')
    durum(masa, lambda x: not x['parca'] and x['ana'] == 10000 and not x['komutanlik'], 'geri alındı / undone')
    masa.keyboard.press('Control+y')
    d = durum(masa, lambda x: len(x['parca']) == 10 and x['toplam'] == 10000, 'yeniden yapıldı / redone')
    bildirimleri_kapat(masa)

    # Geri birlestir
    satir(masa, d['id']).click()
    for k in d['parca']:
        satir(masa, k).scroll_into_view_if_needed()
        satir(masa, k).click(modifiers=['Control'])
    panel = masa.locator(S['coklu_panel'])
    panel.wait_for()
    ortak.bekle(masa, lambda: '10.000' in panel.locator(S['coklu_ozet']).inner_text(), ne='birlik özeti / unit summary')
    panel.locator(S['birlik_birlestir']).click()
    p = masa.locator(S['birlestirme_penceresi'])
    p.wait_for()
    bolum_ac(p, 'extra')
    p.locator(S['birlestir_kalksin']).check()
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached')
    d = durum(masa, lambda x: not x['parca'], 'birleşti / merged')
    if d['ana'] != 10000 or d['komutanlik'] or d['secim'] != [d['id']]:
        raise SenaryoHatasi(f'geri birleştirme / merge back: {d}')
    bildirimleri_kapat(masa)

    # Coklu sec cubugu
    satir(masa, d['id']).click()
    diger = masa.locator(S['oge_satiri']).filter(has_text=ad('a_ordusu')).first
    diger.scroll_into_view_if_needed()
    diger.click(modifiers=['Control'])
    panel.wait_for()
    masa.locator(S['coklu_kip']).click()
    cubuk = masa.locator(S['coklu_cubuk'])
    cubuk.get_by_role('button', name=ad('gorunen_birlikler'), exact=True).click()
    ortak.bekle(masa, lambda: len(masa.evaluate(DURUM_JS, BIRLIK)['secim']) >= 2, ne='görünen birlikler seçildi / visible units selected')
    cubuk.get_by_role('button', name=ad('temizle'), exact=True).click()
    ortak.bekle(masa, lambda: masa.evaluate('() => !window.zorbyStore.hasMulti() && window.zorbyStore.multiAdd === true'), ne='seçim boş, kip açık / cleared, mode stays on')
    cubuk.get_by_role('button', name=ad('tarafin_hepsi')).click()
    masa.locator(S['menu']).get_by_role('menuitem').filter(has_text=taraf['name']).click()
    ortak.bekle(masa, lambda: masa.evaluate('(t) => { const s = window.zorbyStore; const ids = s.selectedItemIds(); return ids.length >= 2 && ids.every((i) => s.rawItem(i).factionId === t); }', taraf['id']),
                ne='tarafın bütün birlikleri / all units of the party')
    o.olc('taraf_secimi', len(masa.evaluate(DURUM_JS, BIRLIK)['secim']), birim='')
    cubuk.get_by_role('button', name=ad('cubugu_kapat'), exact=True).click()

    # Gizlilik: parca adlari oteki delegede yok
    r = denetim.gizli_tara(k2, d2, [BIRLIK])
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'parça adı delegede / part name at the delegate: {r}')

    # Ikiye bol: Shift+D iki ikon, ikisi secili; bildirimdeki "Geri al" geri alir
    bildirimleri_kapat(masa)
    satir(masa, d['id']).click()
    masa.locator(S['harita']).focus()
    masa.keyboard.press('Shift+D')
    IKI_JS = """(b) => { const r = window.zorbyStore.raw; const n = (it) => (it.forces || []).reduce((a, x) => a + x.count, 0);
      const l = r.items.filter((i) => i.title && i.title.startsWith(b)); return { n: l.length, boy: l.map(n).sort(), secim: window.zorbyStore.selectedItemIds().length }; }"""
    ortak.bekle(masa, lambda: masa.evaluate(IKI_JS, BIRLIK) == {'n': 2, 'boy': [5000, 5000], 'secim': 2}, ne='ikiye bölündü / split in half')
    masa.locator(S['bildirim_geri_al']).first.click()
    durum(masa, lambda x: x['ana'] == 10000 and not x['parca'], 'Geri al / undo')

    # 8.4: 1366x768'de birinci kat kaydirmasiz sigar (Esit kipi, demo B Ordusu)
    _, gen, _ = o.baglam('masa-1366', boyut=(1366, 768))
    o.giris(gen, 'kriz_masasi')
    bildirimleri_kapat(gen)
    b_id = gen.evaluate("() => window.zorbyStore.raw.items.find((i) => i.title === 'B Ordusu').id")
    gen.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", b_id)
    gen.locator(S['birlik_bol']).click()
    p = gen.locator(S['bolme_penceresi'])
    p.wait_for()
    ortak.bekle(gen, lambda: gen.evaluate(HAYALET_JS) >= 2, ne='hayalet / ghost')
    yer = ortak.kararli(gen, lambda: (lambda r: r if not r['anim'] else None)(gen.evaluate(HAYALET_YER_JS)), ne='harita ve pencere yerleşti / map and dialog settled')
    if yer['ortulen']:
        raise SenaryoHatasi(f'hayalet pencerenin altında / ghost under the dialog: {yer}')
    w = gen.evaluate(SIGAR_JS)
    o.olc('bolme_ilk_kat_tasma', w['tasma'], hedef=0, birim='px')
    if w['kayma'] or w['belge'] > 1:
        raise SenaryoHatasi(f'1366x768 bölme penceresi / split dialog: {w}')
    foto(gen, '1366')
    p.locator(S['pencere_ilk']).click()
    p.wait_for(state='detached')
    if gen.evaluate(HAYALET_JS):
        raise SenaryoHatasi('Vazgeç sonrası hayalet kaldı / ghost left after cancel')

    # Telefon
    _, tel, _ = o.baglam('telefon-masa', kip='telefon', boyut=(375, 812))
    o.giris(tel, 'kriz_masasi')
    bildirimleri_kapat(tel)
    tel.evaluate("(id) => window.zorbyStore.select({ kind: 'item', id })", d['id'])
    b = tel.locator(S['birlik_bol'])
    b.scroll_into_view_if_needed()
    b.tap()
    p = tel.locator(S['bolme_penceresi'])
    p.wait_for()
    p.locator(S['bol_esit']).fill('4')
    w = tel.evaluate(TASMA_JS)
    if w['belge'] > 1 or w['govde'] > 1 or w['alt'] > 0 or w['kucuk']:
        raise SenaryoHatasi(f'telefonda bölme penceresi / split dialog on the phone: {w}')
    ortak.kararli(tel, lambda: tel.evaluate("() => document.querySelector('#modal-root .modal').getAnimations().filter((a) => a.playState === 'running').length || 'tamam'") == 'tamam' or None, ne='pencere yerleşti / dialog settled')
    foto(tel, 'telefon')
    p.locator(S['pencere_ilk']).tap()
    p.wait_for(state='detached')


SENARYO = dict(ad='s27', baslik=('Birliği böl ve geri birleştir', 'Split a unit and merge it back'), kos=kos)
