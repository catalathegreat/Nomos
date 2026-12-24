# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s30: klavye kisayollari (SPEC-v25 8).
# Kriz Masasi: arac cubugunda Olc'ten sonra "Coklu sec" (Q ile acilir); 6 haritayi uzaklastirmaz, + yakinlastirir; iki birlik secilir,
# Ctrl+3 ile gruba atanir, secim temizlenince 3 grubu geri secer; ok secimi kaydirir, Ctrl+Z geri alir; hesap menusu acikken M araci
# degistirmez; sol sekmeye odakliyken F hedef secme kipini acar, Esc kapatir ve secim kalir; / arama kutusuna gider, Esc haritaya
# doner; "?" penceresinde ilk odak aramada ve "hq" komutanlik satirlarini bulur. SPEC-v28 3, 5.2: birlik ikonunun sag tik menusu en
# cok 15 gorunen satir, en altta Sil, sondan bir onceki "Diger ›" tek duzey alt menuyu acar; denetcide baslik kalemi ad kutusunu
# acar ve odaklar. Secici metni yok: data-* ve sinif adlari.
import ortak
from ortak import SenaryoHatasi

KUR_JS = """async () => {
  const { op } = await import('/js/api.js');
  const s = window.zorbyStore;
  const layer = s.raw.layers.find((l) => !l.locked).id;
  const T = s.raw.unitTypes.find((u) => u.category === 'infantry').id;
  const f = s.raw.factions[0];
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const it = (await op('item:create', { item: { type: 'marker', layerId: layer, title: `K4-K${i + 1}`, factionId: f.id,
      geometry: { type: 'Point', coordinates: [33.6 + i * 0.08, 30.4] }, icon: { key: 'zm:infantry', color: f.color }, forces: [{ typeId: T, count: 50 }] } })).item;
    ids.push(it.id);
  }
  const { getMap } = await import('/js/map.js');
  getMap().setView([30.4, 33.64], 10, { animate: false });
  return ids;
}"""

NOKTA_JS = """(baslik) => {
  const n = [...document.querySelectorAll('.leaflet-marker-icon.zm-item-title')].find((x) => x.textContent.trim() === baslik);
  if (!n) return null;
  const r = n.getBoundingClientRect();
  return [r.left + r.width / 2, r.top - 14];
}"""
SECIM_JS = 'zorbyStore.selectedItemIds().length'
KONUM_JS = '(id) => zorbyStore.rawItem(id).geometry.coordinates[0]'


def nokta(sayfa, baslik):
    return ortak.bekle(sayfa, lambda: sayfa.evaluate(NOKTA_JS, baslik), ne=f'{baslik} ikonu')


def esit(ad, deger, beklenen):
    if deger != beklenen:
        raise SenaryoHatasi(f'{ad}: {deger!r}, beklenen / expected {beklenen!r}')


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    for x in masa.locator('#toast-root .toast-x').all():
        x.click()
    ids = masa.evaluate(KUR_JS)
    harita = masa.locator('#map')

    # 7.1 cubuk: Olc'ten hemen sonra Coklu sec; Q. uygulama_hazir kabuk, baglanti ve harita isaretini bekler; arac cubugunu
    # draw.js modul yuklemesinden sonra doldurur (main-app.js enterApp). Bos cubuk okunmasin (v38 duman duzeltmesi s30).
    masa.locator('#toolbar [data-tool="multi"]').wait_for()
    araclar =masa.evaluate("[...document.querySelectorAll('#toolbar .tool-btn')].map((b) => b.dataset.tool)")
    esit('çubuk sırası / toolbar order', araclar[araclar.index('ruler') + 1], 'multi')
    harita.focus()
    masa.keyboard.press('q')
    esit('Q', masa.locator('#toolbar [data-tool="multi"]').get_attribute('aria-pressed'), 'true')
    masa.keyboard.press('q')
    esit('Q kapat / Q off', masa.locator('#toolbar [data-tool="multi"]').get_attribute('aria-pressed'), 'false')

    # 8.6: 6 uzaklastirmaz; + yakinlastirir
    yak = masa.locator('#status-zoom')
    once = yak.inner_text()
    harita.focus()
    masa.keyboard.press('6')
    masa.keyboard.press('Shift+Equal')
    ortak.bekle(masa, lambda: yak.inner_text() != once, ne='+ yakınlaştırdı')
    if masa.evaluate("import('/js/map.js').then((m) => m.getMap().getZoom())") < 10:
        raise SenaryoHatasi('6 haritayı uzaklaştırdı / 6 zoomed the map out')

    # 8.7: Ctrl+3, temizle, 3
    masa.evaluate("import('/js/map.js').then((m) => { m.getMap().setView([30.4, 33.64], 10, { animate: false }); })")
    masa.mouse.click(*nokta(masa, 'K4-K1'))
    masa.keyboard.down('Shift')
    masa.mouse.click(*nokta(masa, 'K4-K2'))
    masa.keyboard.up('Shift')
    ortak.bekle(masa, lambda: masa.evaluate(SECIM_JS) == 2, ne='iki birlik')
    harita.focus()
    masa.keyboard.press('Control+Digit3')
    masa.keyboard.press('Escape')
    ortak.bekle(masa, lambda: masa.evaluate(SECIM_JS) == 0, ne='seçim temizlendi')
    masa.keyboard.press('3')
    ortak.bekle(masa, lambda: masa.evaluate(SECIM_JS) == 2, ne='3 grubu seçti')

    # 8.5: ok kaydirir, Ctrl+Z geri alir
    x0 = masa.evaluate(KONUM_JS, ids[0])
    harita.focus()
    masa.keyboard.press('ArrowRight')
    ortak.bekle(masa, lambda: masa.evaluate(KONUM_JS, ids[0]) > x0, ne='ok kaydırdı')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(KONUM_JS, ids[0]) == x0, ne='Ctrl+Z geri aldı')

    # v49 H-5, H-10: yarim cizimde Ctrl+Z ve Backspace son noktayi alir; haritaya ve secili ogeye dokunmaz
    nokta_say = "document.querySelectorAll('.leaflet-zMeasure-pane .marker-icon:not(.cursor-marker)').length"
    oge = masa.evaluate('zorbyStore.raw.items.length')
    adim = masa.evaluate('zorbyStore.history.undo')
    harita.focus()
    masa.keyboard.press('l')
    ortak.bekle(masa, lambda: masa.evaluate('zorbyStore.tool') == 'line', ne='L çizgi aracı')
    kutu = harita.bounding_box()
    for i, (dx, dy) in enumerate(((0.12, 0.35), (0.2, 0.45), (0.28, 0.35)), 1):
        masa.mouse.click(kutu['x'] + kutu['width'] * dx, kutu['y'] + kutu['height'] * dy)
        ortak.bekle(masa, lambda: masa.evaluate(nokta_say) == i, ne=f'{i}. nokta kondu / point {i} placed')
    masa.keyboard.press('Control+z')
    masa.keyboard.press('Backspace')
    ortak.bekle(masa, lambda: masa.evaluate(nokta_say) == 1, ne='son iki nokta geri alındı / two points taken back')
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(nokta_say) == 0, ne='nokta kalmadı / no points left')
    esit('araç açık / tool still on', masa.evaluate('zorbyStore.tool'), 'line')
    esit('harita değişmedi / map unchanged', [masa.evaluate('zorbyStore.raw.items.length'), masa.evaluate('zorbyStore.history.undo')], [oge, adim])
    masa.keyboard.press('Escape')
    # araç seçimi bıraktı; "3" az önceki basışa yakın olduğundan odaklama sayılabilir, seçim doğrudan kurulur
    masa.evaluate('(ids) => zorbyStore.selectMany(ids)', ids[:2])
    ortak.bekle(masa, lambda: masa.evaluate(SECIM_JS) == 2, ne='iki birlik yine seçili / two units selected again')

    # 8.2a: hesap menusu acikken M araci degistirmez
    masa.locator('#user-menu .user-btn').click()
    masa.locator('div.menu-pop[role=menu]').wait_for()
    masa.keyboard.press('m')
    esit('menüde M / M in the menu', masa.evaluate('zorbyStore.tool'), 'select')
    masa.keyboard.press('Escape')

    # 8.2b: sol sekmeye odakliyken F; Esc kipi kapatir, secim kalir
    masa.locator('#left-tabs [data-tab="layers"]').click()
    masa.keyboard.press('f')
    ortak.bekle(masa, lambda: masa.evaluate("zorbyStore.pick && zorbyStore.pick.mode") == 'attack', ne='F hedef seçme kipi')
    masa.locator('.zm-pickbar:not([hidden])').wait_for()
    masa.keyboard.press('Escape')
    ortak.bekle(masa, lambda: masa.evaluate('zorbyStore.pick') is None, ne='Esc kipi kapattı')
    esit('seçim kaldı / selection kept', masa.evaluate(SECIM_JS), 2)

    # 8.4 /: arama; Esc haritaya
    harita.focus()
    masa.keyboard.press('/')
    ortak.bekle(masa, lambda: masa.evaluate("document.activeElement.classList.contains('layer-search')"), ne='/ arama kutusu')
    masa.keyboard.press('Escape')
    ortak.bekle(masa, lambda: masa.evaluate("document.activeElement.id") == 'map', ne='Esc haritaya')

    # 8.8 ? penceresi
    masa.keyboard.press('Shift+Slash')
    masa.locator('#modal-root .shortcut-groups').wait_for()
    ortak.bekle(masa, lambda: masa.evaluate("document.activeElement.classList.contains('shortcut-search')"), ne='ilk odak aramada')
    masa.keyboard.type('hq')
    satir = masa.locator('#modal-root .shortcut-group tbody tr')
    ortak.bekle(masa, lambda: 0 < satir.count() <= 6, ne='hq komutanlık satırları')
    o.olc('hq_satir', satir.count(), birim='')
    masa.keyboard.press('Escape')
    masa.locator('#modal-root .shortcut-groups').wait_for(state='detached')

    # SPEC-v28 3: sag tik menusu (birlik ikonu, secimin icinde)
    masa.mouse.click(*nokta(masa, 'K4-K1'), button='right')
    menu = masa.locator('.zm-cmenu:not(.zm-cmenu-sub)')
    menu.wait_for()
    satirlar = menu.locator(':scope > .zm-cmenu-item')
    n = satirlar.count()
    o.olc('sag_tik_satir', n, birim='')
    if n > 15:
        raise SenaryoHatasi(f'sağ tık menüsü {n} satır / the context menu has {n} rows (> 15)')
    if 'danger' not in (satirlar.nth(n - 1).get_attribute('class') or ''):
        raise SenaryoHatasi('Sil en altta değil / Delete is not last')
    diger = satirlar.nth(n - 2)
    esit('Diğer ›', diger.get_attribute('aria-haspopup'), 'menu')
    diger.click()
    alt = masa.locator('.zm-cmenu.zm-cmenu-sub')
    alt.wait_for()
    if alt.locator(':scope > .zm-cmenu-item').count() < 3:
        raise SenaryoHatasi('Diğer alt menüsü eksik / the More submenu is short')
    esit('iç içe alt menü yok / no nested submenu', alt.locator('[aria-haspopup="menu"]').count(), 0)
    masa.keyboard.press('Escape')
    alt.wait_for(state='detached')
    masa.keyboard.press('Escape')
    menu.wait_for(state='detached')

    # SPEC-v28 5.2: denetcide baslik kalemi "Ad ve gorunum"u acar, ad kutusuna odak
    masa.keyboard.press('Escape')
    ortak.bekle(masa, lambda: masa.evaluate(SECIM_JS) == 0, ne='seçim temizlendi (2)')
    masa.mouse.click(*nokta(masa, 'K4-K1'))
    kalem = masa.locator('#inspector .insp-head .insp-rename')
    kalem.wait_for()
    kalem.click()
    ortak.bekle(masa, lambda: masa.evaluate(
        "(() => { const a = document.activeElement; return !!a && a.dataset.field === 'title' && !!a.closest('details[open]'); })()"),
        ne='kalem ad kutusunu açtı')
    # v28 gecis 2 (K2, WCAG 2.4.11): odaktaki ad kutusu yapiskan alt eylem cubugunun altinda kalmaz
    ortu = masa.evaluate("""() => { const a = document.activeElement; const r = a.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      return hit === a || a.contains(hit) ? '' : `${hit ? hit.className : 'yok'} y ${Math.round(r.top)}-${Math.round(r.bottom)}`; }""")
    if ortu:
        raise SenaryoHatasi(f'ad kutusu örtülü / name field covered: {ortu}')
    masa.keyboard.press('Escape')


SENARYO = dict(ad='s30', baslik=('Kısayollar', 'Shortcuts'), kos=kos)
