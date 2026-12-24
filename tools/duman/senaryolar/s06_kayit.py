# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s06: kayit noktasi ve oynatici.
# Kriz Masasi Gecmis sekmesinden iki kayit noktasi alir (arada haritada bir degisiklik), "Kayitlari oynat" ile
# oynaticiyi acar. Olcut: serit "(1/2)"; onizlemede yazma araclari pasif; "Sonraki" ile "(2/2)", sonra "Simdi"; "Cik"
# ile oynatici kapanir ve yazma araclari geri gelir. Sonra ilk kayda donulur: o an bagli olmayan delege ve oteki masa sonraki
# girisinde ayni tek satiri bir kez okur, ilk kez giren gozlemci ve donduren masa okumaz; sunumdaki masa (kaydi da geri alinan tarihi de) sunum bitince okur (v50 kol C).
# Arka sekmede bekleyen donus satiri, donusten sonra gelen ayin ozetini silmez.
import re

import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec


def kayit_al(masa, n):
    masa.locator(S['kayit_al']).click()
    p = ortak.pencere(masa)
    p.get_by_label(ad('kayit_adi'), exact=True).wait_for()
    p.get_by_role('button', name=ad('kaydet'), exact=True).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.locator(S['kayit_sayaci']).inner_text().strip().endswith(str(n)), ne=f'{n}. kayıt listede')


def yazma_pasif_mi(masa):
    return masa.evaluate("""(sel) => { const b = document.querySelector(sel);
      return document.body.classList.contains('round-preview') && (!b || b.disabled || b.offsetParent === null); }""", S['arac'].format(ad='marker'))


DONUS = re.compile('döndürül|döndürdü|returned|Oyun tarihi geri alındı')


def haberler(s):
    """Ekran butunuyle kurulunca (Gelismeler'deki dunya bolumu en son iner) okunan donus haberleri"""
    s.locator('.wld-section').wait_for(state='attached')
    return ortak.kararli(s, lambda: ['-', *(x for x in s.locator('.toast .toast-text').all_inner_texts() if DONUS.search(x))], ne='bildirimler / notifications')[1:]


def yeni_sekme(o, ctx):
    """Ayni tarayicida yeniden giris (yerel depo ve jeton durur). Doner: (sayfa, donus haberleri)"""
    s = ctx.new_page()
    s.goto(o.sunucu.adres + '/')
    ortak.uygulama_hazir(s)
    return s, haberler(s)


def donus_haberi(o, masa):
    d_ctx, d, _ = o.baglam('delege', dil='en')
    o.giris(d, 'savunma_bakani')
    m_ctx, m, _ = o.baglam('masa2')
    o.giris(m, 'kriz_masasi')
    d.close()
    m.close()
    kayit = masa.evaluate("() => import('/js/api.js').then((m) => m.op('snapshot:list')).then((r) => r.snapshots[0].id)")
    don = lambda: masa.evaluate("(id) => import('/js/api.js').then((m) => m.op('snapshot:restore', { id }))", kayit)
    don()
    for ctx, ad_, beklenen in ((d_ctx, 'delege', 'The map was returned to a save point'), (m_ctx, 'masa2', 'kaydına döndürdü')):
        s, ilk = yeni_sekme(o, ctx)
        if len(ilk) != 1 or beklenen not in ilk[0]:
            raise SenaryoHatasi(f'{ad_}: dönüş haberi tek satır değil / the news of the return is not one line: {ilk}')
        o.ekran(s, f'donus-{ad_}')
        s.close()
        s, son = yeni_sekme(o, ctx)
        if son:
            raise SenaryoHatasi(f'{ad_}: dönüş haberi ikinci kez / the news of the return came twice: {son}')
    # sunumdaki masa: salon kaydin adini okumaz (canli ve yenilenince); satir sunum bitince bir kez gelir
    sun = lambda: s.evaluate("() => Promise.all([import('/js/shell.js'), import('/js/store.js')]).then(([k, m]) => { k.keepPresenting(m.store.raw.session.id); m.store.setPresenting(true); })")
    sun()
    don()
    canli = haberler(s)
    s.reload()
    s.locator('#present-exit').wait_for()
    perde = canli + haberler(s)
    s.locator('#present-exit button').click()
    sonra = haberler(s)
    if perde or len(sonra) != 1 or 'kaydına döndürdü' not in sonra[0]:
        raise SenaryoHatasi(f'sunumda dönüş haberi / the news of the return while presenting: {perde}, sonra / after: {sonra}')
    s.locator('.toast', has_text=DONUS).first.wait_for(state='detached')
    # sunum basliginda ilerleyip geri alinan tarih: sunum bitince bugunku tarihle tek satir
    sun()
    for gun in ('2031-12-01', '2031-06-01', '2031-11-01'):
        masa.evaluate("(gameDate) => import('/js/api.js').then((m) => m.op('session:update', { patch: { settings: { gameDate } } }))", gun)
        s.locator('.present-date', has_text='/'.join(reversed(gun.split('-')))).wait_for()
    # katman gorunurlugu degisince bagli masaya tam durum gider: bekleyen haber silinmez
    masa.evaluate("""() => Promise.all([import('/js/api.js'), import('/js/store.js')]).then(async ([a, { store }]) => {
      const { id, visibility } = store.raw.layers[0];
      for (const v of [{ ...visibility, mode: visibility.mode === 'admin' ? 'public' : 'admin' }, visibility]) await a.op('layer:update', { id, patch: { visibility: v } }); })""")
    perde = haberler(s)
    s.locator('#present-exit button').click()
    sonra = haberler(s)
    if perde or len(sonra) != 1 or 'Oyun tarihi geri alındı: 01/11/2031' not in sonra[0]:
        raise SenaryoHatasi(f'sunumda geri alınan tarih / the date moved back while presenting: {perde}, sonra / after: {sonra}')
    # arka sekmede donus, ardindan yeni ayin ozeti: one gelince ikisi de okunur; donusten onceki ozet kalkmistir
    arkada = lambda v: s.evaluate("(v) => { Object.defineProperty(document, 'hidden', { get: () => v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); }", v)
    ilerle = lambda gun: masa.evaluate("(gameDate) => import('/js/api.js').then((m) => m.op('session:update', { patch: { settings: { gameDate } } }))", gun)
    ozet = lambda gun: s.locator('.toast', has_text=re.compile(f'^{gun}: ')).filter(has=s.locator('.toast-action'))
    masa.evaluate("""() => Promise.all([import('/js/api.js'), import('/js/gov-model.js')]).then(([a, M]) =>
      a.op('gov:update', { id: 'BWA', patch: M.setupPatch({ kind: 'middle', size: 'm', currency: 'USD' }) }))""")
    s.wait_for_function("() => window.zorbyStore.raw.govs.BWA")
    ortak.bekle(s, lambda: not s.evaluate("() => import('/js/eco-notify.js').then((m) => m.ecoNotifyBusy())"), ne='toplama penceresi kapandı / the collecting window closed')
    ilerle('2032-01-01')
    kayit = masa.evaluate("() => import('/js/api.js').then((m) => m.op('snapshot:create', { name: 'Ocak' })).then((r) => r.snapshot.id)")
    ilerle('2032-02-01')
    ozet('01/02/2032').wait_for()
    arkada(True)
    don()
    ozet('01/02/2032').wait_for(state='detached', timeout=3000)
    ilerle('2032-03-01')
    ozet('01/03/2032').wait_for()
    arkada(False)
    s.locator('.toast', has_text='kaydına döndürdü').wait_for()
    if ozet('01/03/2032').count() != 1:
        raise SenaryoHatasi('dönüş satırı sonraki ayın özetini kaldırdı / the news of the return removed the summary of the month after it')
    o.ekran(s, 'donus-ve-ozet')
    s.close()
    _, g, _ = o.baglam('gozlemci')
    o.giris(g, 'gozlemci')
    masa.reload()
    ortak.uygulama_hazir(masa)
    for s, ad_ in ((g, 'ilk giren'), (masa, 'döndüren')):
        metin = haberler(s)
        if metin:
            raise SenaryoHatasi(f'{ad_} dönüş haberi okudu / read the news of the return: {metin}')


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    masa.locator(sec('sekme', ad='log')).click()
    kayit_al(masa, 1)
    # Iki kayit arasinda haritada bir degisiklik: on kosul, konunun kendisi degil (soketle)
    o.hazirla('islemler', {'islemler': [{'kind': 'session:update', 'patch': {'settings': {'zoom': 8}}}]})
    kayit_al(masa, 2)

    masa.locator(S['oynat']).click()
    serit = masa.locator(S['oynatici_baslik'])
    serit.wait_for()
    ortak.bekle(masa, lambda: '(1/2)' in serit.inner_text(), ne='şerit (1/2)')
    if not re.search(ad('kayit_n', n=1), serit.inner_text()):
        raise SenaryoHatasi(f'şeritte ilk kaydın adı yok / the first save point name is missing: {serit.inner_text()!r}')
    ortak.bekle(masa, lambda: yazma_pasif_mi(masa), ne='önizlemede yazma araçları pasif')

    masa.locator(S['oynat_sonraki']).click()
    ortak.bekle(masa, lambda: '(2/2)' in serit.inner_text(), ne='şerit (2/2)')
    masa.locator(S['oynat_sonraki']).click()
    ortak.bekle(masa, lambda: serit.inner_text().startswith(ad('simdi')), ne='şerit Şimdi')

    masa.locator(S['oynat_cik']).click()
    masa.locator(S['oynatici']).wait_for(state='detached')
    ortak.bekle(masa, lambda: masa.locator(sec('arac', ad='marker')).is_enabled() and not yazma_pasif_mi(masa), ne='yazma araçları geri geldi')
    donus_haberi(o, masa)


SENARYO = dict(ad='s06', baslik=('Kayıt noktası ve kayıtları oynatma', 'Save points and the player'), kos=kos, cekirdek=True)
