# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s65: katman sirasi (v51).
# Sahibin sikayeti: "layer yaratiyorum asagi yukari gitmiyor". Kriz Masasi iki yeni katman (KX, KY) olusturur; ikisi listenin
# sonuna gelir. Masa (1440x900): basliktaki tutamak gorunur (imlec grab, ipucu TR), tutamaktan surukleyip Esc ile vazgecer (sira ayni),
# KX'i surukleyerek listenin en ustune tasir (kenarda liste kendiliginden kayar, ilk katmanin ustunde yerlestirme cizgisi), Ctrl+Z
# eski siraya tek adimda doner, Ctrl+Y yeniden; ⋯ menusunden "En alta taşı"; odakli baslikta Alt+Yukari bir adim (odak baslikta
# kalir). Oge sirasi: yeni bos KY'ye konan uc oge tutamaktan surukleyerek siralanir, Alt+Yukari, baska katmandan konumlu tasima,
# coklu secim, kilitli katmanda ve arama acikken menu satirlari sonuk. 1366 px'te panel tasmaz. Telefon (390x844 dokunmatik):
# tutamakta tarayici kaydirmasi kapali, tutamaga dokunmak menuyu acar ("En üste taşı"), tutamaktan dokunmatik surukleme katmani
# ve ogeyi tasir, panel yatay tasmaz. Delegede tutamak yok. Secici metni yok: data-* ve sinif adlari.
# v51 sinama bulgulari: Chromium'da parmak hareketi gercek dokunmatik olaylarla (CDP Input.dispatchTouchEvent) uretilir; tarayicinin
# tutamaktaki svg'ye ortuk yakalamasi katman suruklemesini bitirmemeli. Oge suruklenirken satir yeniden kurulursa (yama) parmak
# kalkinca surukleme temiz biter. Masada acik ve uzun bir katmanin govdesinin alt yarisinda yer o katmanin alti; cizgi panelin
# disinda kaldigi icin panelin alt kenarinda isaret ve katmanin adi gorunur.
# Ikinci sinama: imlec ya da parmak listenin ust kenarinda KIPIRDAMADAN durunca liste surukleme bitene kadar kaymayi surdurur
# (once ~250 ms sonra kesiliyordu). Masada fareyle 40 bos katmanli uzun listede katman; telefonda parmakla katman ve uzun
# katmanin son ogesi.
# Ucuncu sinama: basliga fareyle tiklamak (ad, tutamak menusu ve Esc, goz dugmesi) basligi odaklar ve Alt+ok calisir (once odak
# govdede kaliyordu; WebKit dugmeye tikta odak vermez). Art arda Alt+Yukari ve menuden "En üste taşı" sonrasi tasinan katman
# panelin gorunen yerinde kalir. Suruklenen katmanin ad etiketi ekranin icinde, tek satir (uzun ad kisaltilir; masa ve telefon).
import ortak
from ortak import SenaryoHatasi
from secici import S

KUR_JS = """async () => {
  const { op } = await import('/js/api.js');
  const kx = (await op('layer:create', { layer: { name: 'KX Yeni', visibility: { mode: 'public' } } })).layer;
  const ky = (await op('layer:create', { layer: { name: 'KY Yeni', visibility: { mode: 'public' } } })).layer;
  return { kx: kx.id, ky: ky.id };
}"""
OGE_JS = """async ([lid, adlar]) => {
  const { op } = await import('/js/api.js');
  const out = {};
  let i = 0;
  for (const k of adlar) {
    const it = (await op('item:create', { item: { type: 'marker', layerId: lid, title: k, visibility: { mode: 'inherit' },
      geometry: { type: 'Point', coordinates: [35.2 + (i++) * 0.04, 33.4] } } })).item;
    out[k] = it.id;
  }
  return out;
}"""
SIRA_JS = "() => zorbyStore.view().layers.map((l) => l.id)"
OGELER_JS = """(lid) => [...document.querySelectorAll(`#layers-host .layer[data-layer="${lid}"] .item-row[data-id]`)]
  .map((r) => r.querySelector('.item-title').textContent.trim())"""
TASMA_JS = """() => { const p = document.getElementById('panel-layers');
  const heads = [...p.querySelectorAll('.layer-head, .item-row')].filter((n) => n.scrollWidth > n.clientWidth + 1).length;
  return { panel: p.scrollWidth - p.clientWidth, heads }; }"""
# Dokunmatik surukleme: Playwright yalniz dokunus (tap) uretir; parmak hareketi gercek PointerEvent'lerle (pointerType touch)
# tutamagin uzerinde uretilir. Uygulama gercek yerlesimden (getBoundingClientRect, elementFromPoint) karar verir.
DOKUN_SURUKLE_JS = """([sel, hedefSel, oran]) => {
  const g = document.querySelector(sel);
  const h = document.querySelector(hedefSel);
  if (!g || !h) return 'yok';
  const r = g.getBoundingClientRect();
  const t = h.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y0 = r.top + r.height / 2;
  const y1 = t.top + t.height * oran;
  const ev = (type, y, buttons) => g.dispatchEvent(new PointerEvent(type, { pointerId: 41, pointerType: 'touch', isPrimary: true,
    bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons }));
  const down = !ev('pointerdown', y0, 1);
  for (let i = 1; i <= 6; i++) ev('pointermove', y0 + (y1 - y0) * i / 6, 1);
  ev('pointerup', y1, 0);
  return down ? 'engellendi' : 'serbest';
}"""


def esit(ad, deger, beklenen):
    if deger != beklenen:
        raise SenaryoHatasi(f'{ad}: {deger!r}, beklenen / expected {beklenen!r}')


def blok(s, lid):
    return s.locator(f'#layers-host .layer[data-layer="{lid}"]')


def tutamak(s, lid):
    return s.locator(f'#layers-host .layer[data-layer="{lid}"] > .layer-head > .drag-grip')


def satir(s, oid):
    return s.locator(f'#layers-host .item-row[data-id="{oid}"]')


def sira(s):
    return s.evaluate(SIRA_JS)


def kapat_bildirim(s):
    for x in s.locator('#toast-root .toast-x').all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001
            pass


def menu_sec(s, etiket, dokun=False):
    menu = s.locator(S['menu'])
    menu.wait_for()
    n = menu.locator('.menu-item').filter(has=s.locator('.menu-label', has_text=etiket)).first
    n.tap() if dokun else n.click()
    menu.wait_for(state='detached')


# Sentetik dokunmatik olay: sel verilirse o dugume, verilmezse (x, y) noktasindaki dugume (yeniden kurulan satirdan sonra
# eski tutamak DOM'da yoktur; gercek tarayici da olayi noktadaki dugume verir)
DOKUN_OLAY_JS = """([sel, type, x, y, buttons]) => {
  const n = sel ? document.querySelector(sel) : document.elementFromPoint(x, y);
  if (!n) return false;
  n.dispatchEvent(new PointerEvent(type, { pointerId: 42, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true,
    clientX: x, clientY: y, button: 0, buttons }));
  return true;
}"""
UZUN_JS = """async (n) => {
  const { op } = await import('/js/api.js');
  const ku = (await op('layer:create', { layer: { name: 'KU Uzun', visibility: { mode: 'public' } } })).layer;
  for (let i = 0; i < n; i++) {
    await op('item:create', { item: { type: 'marker', layerId: ku.id, title: 'U' + String(i).padStart(2, '0'), visibility: { mode: 'inherit' },
      geometry: { type: 'Point', coordinates: [35.3 + i * 0.01, 33.6] } } });
  }
  return ku.id;
}"""


KARE_JS = '() => new Promise((r) => requestAnimationFrame(() => r()))'


class Parmak:
    """Dokunmatik parmak. Chromium: gercek dokunmatik olaylar (CDP); tarayicinin ortuk imlec yakalamasi da olur. Firefox ve
    WebKit: sayfa icinde PointerEvent (Playwright parmak hareketi uretemez)."""

    def __init__(self, ctx, t):
        self.t = t
        self.c = ctx.new_cdp_session(t) if ortak.MOTOR == 'chromium' else None

    def _cdp(self, typ, pts):
        self.c.send('Input.dispatchTouchEvent', {'type': typ, 'touchPoints': [{'x': x, 'y': y, 'id': 1} for x, y in pts]})

    def bas(self, sel, x, y):
        if self.c:
            self._cdp('touchStart', [(x, y)])
        elif not self.t.evaluate(DOKUN_OLAY_JS, [sel, 'pointerdown', x, y, 1]):
            raise SenaryoHatasi(f'dokunulacak düğüm yok / nothing to touch: {sel}')

    def git(self, x0, y0, x1, y1, adim=6):
        for i in range(1, adim + 1):
            x, y = x0 + (x1 - x0) * i / adim, y0 + (y1 - y0) * i / adim
            if self.c:
                self._cdp('touchMove', [(x, y)])
                self.t.evaluate(KARE_JS)
            else:
                self.t.evaluate(DOKUN_OLAY_JS, [None, 'pointermove', x, y, 1])

    def kaldir(self, x, y):
        if self.c:
            self._cdp('touchEnd', [])
        else:
            self.t.evaluate(DOKUN_OLAY_JS, [None, 'pointerup', x, y, 0])

    def iptal(self, x, y):
        if self.c:
            self._cdp('touchCancel', [])
        else:
            self.t.evaluate(DOKUN_OLAY_JS, [None, 'pointercancel', x, y, 0])


def orta(kutu):
    return kutu['x'] + kutu['width'] / 2, kutu['y'] + kutu['height'] / 2


def surukle_fare(s, kaynak, hedef_xy, ara=None):
    """Tutamaktan fareyle surukler; ara(): birakmadan once cagrilir (isaret denetimi). Doner: ara()'nin sonucu."""
    kutu = kaynak.bounding_box()
    s.mouse.move(kutu['x'] + kutu['width'] / 2, kutu['y'] + kutu['height'] / 2)
    s.mouse.down()
    s.mouse.move(kutu['x'] + kutu['width'] / 2, kutu['y'] + kutu['height'] / 2 - 12, steps=3)
    s.mouse.move(*hedef_xy, steps=8)
    sonuc = ara() if ara else None
    s.mouse.up()
    return sonuc


def masa_katman(o, s, kx, ky):
    ilk = sira(s)
    esit('yeni katmanlar sonda / new layers at the end', ilk[-2:], [kx, ky])
    g = tutamak(s, kx)
    g.scroll_into_view_if_needed()
    if not g.is_visible():
        raise SenaryoHatasi('katman tutamağı görünmüyor / the layer grip is not visible')
    g.hover()
    esit('tutamak imleci / grip cursor', g.evaluate('(n) => getComputedStyle(n).cursor'), 'grab')
    if 'Sürükleyerek taşı' not in (g.get_attribute('title') or ''):
        raise SenaryoHatasi('tutamak ipucu yok / the grip has no hint')
    o.ekran(s, '01-tutamak')

    # Esc: surukleme sirasinda vazgecer
    kutu = g.bounding_box()
    s.mouse.move(kutu['x'] + 6, kutu['y'] + 6)
    s.mouse.down()
    s.mouse.move(kutu['x'] + 6, kutu['y'] - 60, steps=6)
    ortak.bekle(s, lambda: blok(s, kx).evaluate('(n) => n.classList.contains("ldragging")'), ms=3000, ne='sürükleniyor / dragging')
    s.keyboard.press('Escape')
    s.mouse.up()
    esit('Esc sonrası sıra / order after Esc', sira(s), ilk)
    esit('Esc sonrası işaret / marks after Esc', s.locator('#layers-host .ldragging, #layers-host .ldrop-before, #layers-host .ldrop-after').count(), 0)

    # en uste: kenarda liste kendiliginden kayar
    ilk_blok = ilk[0]
    pane = s.locator('#panel-layers')
    s.evaluate(f"""document.querySelector('#layers-host .layer[data-layer="{kx}"]').scrollIntoView({{ block: 'end' }})""")
    kutu = g.bounding_box()
    x = kutu['x'] + kutu['width'] / 2
    s.mouse.move(x, kutu['y'] + kutu['height'] / 2)
    s.mouse.down()
    s.mouse.move(x, kutu['y'] - 20, steps=4)
    ust = s.evaluate("document.querySelector('#layers-host .layers-top').getBoundingClientRect().bottom")
    adim = [0]

    def yukari():
        adim[0] += 1
        s.mouse.move(x, ust + 4 + (adim[0] % 2))
        return pane.evaluate('(n) => n.scrollTop') <= 0
    ortak.bekle(s, yukari, ms=15000, ne='liste en üste kaydı / the list scrolled to the top')
    hedef = blok(s, ilk_blok).locator('.layer-head').bounding_box()
    s.mouse.move(x, hedef['y'] + 6, steps=4)
    ortak.bekle(s, lambda: blok(s, ilk_blok).evaluate('(n) => n.classList.contains("ldrop-before")'), ms=3000, ne='yerleştirme çizgisi / drop line')
    # cizgi gercekten boyanir (koyu temada kartlarin golgesini kaldiran kural cizgiyi de siliyordu)
    esit('çizgi boyanıyor / the drop line is painted', blok(s, ilk_blok).evaluate('(n) => getComputedStyle(n).boxShadow') != 'none', True)
    o.ekran(s, '02-cizgi')
    s.mouse.up()
    ortak.bekle(s, lambda: sira(s)[0] == kx, ne='KX en üstte / KX on top')
    yeni = sira(s)

    # tek Ctrl+Z eski sira, Ctrl+Y yeniden
    s.locator('#map').focus()
    s.keyboard.press('Control+z')
    ortak.bekle(s, lambda: sira(s) == ilk, ne='Ctrl+Z')
    s.keyboard.press('Control+y')
    ortak.bekle(s, lambda: sira(s) == yeni, ne='Ctrl+Y')
    kapat_bildirim(s)

    # menu: En alta tasi
    tutamak(s, kx).scroll_into_view_if_needed()
    blok(s, kx).locator('.layer-head .more-btn').click()
    menu_sec(s, 'En alta taşı')
    ortak.bekle(s, lambda: sira(s)[-1] == kx, ne='En alta taşı')

    # Alt+Yukari odakli baslikta; odak baslikta kalir
    blok(s, kx).locator('.layer-head .caret-btn').focus()
    s.keyboard.press('Alt+ArrowUp')
    ortak.bekle(s, lambda: sira(s)[-2] == kx, ne='Alt+Yukarı')
    ortak.bekle(s, lambda: s.evaluate("() => (document.activeElement.closest('.layer') || {}).dataset?.layer") == kx, ms=3000, ne='odak başlıkta / focus on the head')
    kapat_bildirim(s)
    masa_odak(o, s, kx)


def masa_odak(o, s, kx):
    """Basliga fareyle tiklamak basligi odaklar (ad, tutamak menusu Esc ile, goz dugmesi; WebKit dugmede odak vermez) ve
    Alt+ok katmani tasir. Baslik sekme sirasinda degil (tabindex -1), ekran okuyucuda adi var."""
    head = blok(s, kx).locator(':scope > .layer-head')
    esit('başlık tabindex / head tabindex', head.get_attribute('tabindex'), '-1')
    if 'KX Yeni' not in (head.get_attribute('aria-label') or ''):
        raise SenaryoHatasi(f'başlığın adı yok / the head has no name: {head.get_attribute("aria-label")!r}')
    if 'tıklayıp' not in (tutamak(s, kx).get_attribute('title') or ''):
        raise SenaryoHatasi('tutamak ipucu tıklamayı söylemiyor / the grip hint does not mention clicking')

    def adim(ne, tikla, tus, yer, foto=None):
        s.locator('#map').focus()
        head.scroll_into_view_if_needed()
        tikla()
        odak = s.evaluate(ODAK_JS)
        if not odak or odak['lid'] != kx:
            raise SenaryoHatasi(f'{ne}: odak başlıkta değil / focus is not on the head: {odak}')
        s.keyboard.press(tus)
        ortak.bekle(s, lambda: sira(s).index(kx) == yer, ms=4000, ne=f'{ne}: {tus}')
        ortak.bekle(s, lambda: (s.evaluate(ODAK_JS) or {}).get('lid') == kx, ms=3000, ne=f'{ne}: odak kaldı / focus stays')
        son = s.evaluate(ODAK_JS)
        if foto:
            foto()
        kapat_bildirim(s)
        return son
    n = len(sira(s))
    odak = adim('ada tık / click on the name', lambda: head.locator('.layer-name').click(), 'Alt+ArrowDown', n - 1,
                lambda: o.ekran(s, '09-baslik-odak'))
    # klavyeyle tasindiktan sonra odak halkasi gorunur
    if not odak['halka']:
        raise SenaryoHatasi(f'odak halkası görünmüyor / no focus ring: {odak}')

    def tutamak_menu():
        tutamak(s, kx).click()
        s.locator(S['menu']).wait_for()
        s.keyboard.press('Escape')
        s.locator(S['menu']).wait_for(state='detached')
    adim('tutamak menüsü ve Esc / grip menu and Esc', tutamak_menu, 'Alt+ArrowUp', n - 2)
    goz = head.locator('.eye-btn')
    adim('göz düğmesi / eye button', lambda: goz.click(), 'Alt+ArrowDown', n - 1)
    goz.click()
    # KX eski yerine (sondan ikinci; sonraki adimlarin yerlesimi buna bagli): basligin bos yerine tik
    adim('başlığın boş yeri / empty part of the head', lambda: head.click(position={'x': 200, 'y': 6}), 'Alt+ArrowUp', n - 2)
    ortak.bekle(s, lambda: goz.get_attribute('aria-pressed') == 'true', ms=3000, ne='göz geri açıldı / eye back on')


def masa_izle(o, s):
    """Uzun listede odakli baslikta art arda Alt+Yukari ve menuden "En üste taşı": tasinan katman panelin gorunen yerinde kalir."""
    once = sira(s)
    hedef = once[-3]
    s.evaluate(f"""document.querySelector('#layers-host .layer[data-layer="{hedef}"]').scrollIntoView({{ block: 'center' }})""")
    # tiklayip odaklama masa_odak'ta; burada yalniz izleme (odak basliktaki dugmede)
    blok(s, hedef).locator(':scope > .layer-head .caret-btn').focus()
    i0 = once.index(hedef)
    for k in range(12):
        s.keyboard.press('Alt+ArrowUp')
        ortak.bekle(s, lambda: sira(s).index(hedef) == i0 - k - 1, ms=4000, ne=f'Alt+Yukarı {k + 1}')
        ortak.bekle(s, lambda: s.evaluate(GORUNUR_JS, hedef), ms=2000, ne=f'Alt+Yukarı {k + 1}: katman görünür / layer in view')
    o.ekran(s, '10-alt-yukari-izler')
    kapat_bildirim(s)
    ikinci = sira(s)[-2]
    blok(s, ikinci).scroll_into_view_if_needed()
    blok(s, ikinci).locator(':scope > .layer-head .more-btn').click()
    menu_sec(s, 'En üste taşı')
    ortak.bekle(s, lambda: sira(s)[0] == ikinci, ne='En üste taşı')
    ortak.bekle(s, lambda: s.evaluate(GORUNUR_JS, ikinci), ms=2000, ne='En üste: katman görünür / layer in view')
    kapat_bildirim(s)


def masa_oge(o, s, kx, ky):
    # yeni bos katmana uc oge
    y = s.evaluate(OGE_JS, [ky, ['S1', 'S2', 'S3']])
    satir(s, y['S3']).wait_for()
    esit('KY ilk / KY first', s.evaluate(OGELER_JS, ky), ['S1', 'S2', 'S3'])
    # tutamaktan surukle: S1 -> S3'un alt yarisi
    s.evaluate(f"""document.querySelector('#layers-host .item-row[data-id="{y['S3']}"]').scrollIntoView({{ block: 'center' }})""")
    hedef = satir(s, y['S3']).bounding_box()
    tut = satir(s, y['S1']).locator('.drag-grip')

    def cizgi():
        return ortak.bekle(s, lambda: satir(s, y['S3']).evaluate('(n) => n.classList.contains("drop-after")'), ms=3000, ne='öğe çizgisi / item drop line')
    surukle_fare(s, tut, (hedef['x'] + 40, hedef['y'] + hedef['height'] * 0.8), cizgi)
    ortak.bekle(s, lambda: s.evaluate(OGELER_JS, ky) == ['S2', 'S3', 'S1'], ne='öğe sürükleme / item drag')
    satir(s, y['S1']).focus()
    s.keyboard.press('Alt+ArrowUp')
    ortak.bekle(s, lambda: s.evaluate(OGELER_JS, ky) == ['S2', 'S1', 'S3'], ne='öğe Alt+Yukarı')

    # baska katmandan konumlu tasima: KX'teki Z1, KY'de S1'in ustune
    z = s.evaluate(OGE_JS, [kx, ['Z1', 'Z2', 'Z3']])
    satir(s, z['Z3']).wait_for()
    s.evaluate(f"""document.querySelector('#layers-host .item-row[data-id="{z['Z1']}"]').scrollIntoView({{ block: 'center' }})""")
    hedef = satir(s, y['S1']).bounding_box()
    if hedef is None or hedef['y'] < 0 or hedef['y'] > 860:
        raise SenaryoHatasi(f'KY satırı görünmüyor / the KY row is off screen: {hedef}')
    surukle_fare(s, satir(s, z['Z1']).locator('.drag-grip'), (hedef['x'] + 40, hedef['y'] + hedef['height'] * 0.2))
    ortak.bekle(s, lambda: s.evaluate(OGELER_JS, ky) == ['S2', 'Z1', 'S1', 'S3'], ne='katmanlar arası / across layers')

    # coklu secim: Z2 ve Z3 KY'nin ilk satirinin ustune
    satir(s, z['Z2']).click(modifiers=['Control'])
    satir(s, z['Z3']).click(modifiers=['Control'])
    hedef = satir(s, y['S2']).bounding_box()
    surukle_fare(s, satir(s, z['Z3']).locator('.drag-grip'), (hedef['x'] + 40, hedef['y'] + hedef['height'] * 0.2))
    ortak.bekle(s, lambda: s.evaluate(OGELER_JS, ky) == ['Z2', 'Z3', 'S2', 'Z1', 'S1', 'S3'], ne='çoklu seçim / multiple selection')
    o.ekran(s, '03-ogeler')
    kapat_bildirim(s)

    # kilitli katman: menu sonuk, Alt+ok bir sey yapmaz
    s.evaluate("""async (lid) => { const { op } = await import('/js/api.js'); await op('layer:update', { id: lid, patch: { locked: true } }); }""", ky)
    ortak.bekle(s, lambda: blok(s, ky).evaluate('(n) => n.classList.contains("locked")'), ne='kilitli / locked')
    satir(s, y['S1']).click(button='right')
    menu = s.locator(S['menu'])
    menu.wait_for()
    if not all(b.is_disabled() for b in menu.locator('.menu-item').all()):
        raise SenaryoHatasi('kilitli katmanda sıra menüsü açık / reorder menu open on a locked layer')
    s.keyboard.press('Escape')
    satir(s, y['S1']).focus()
    s.keyboard.press('Alt+ArrowDown')
    s.evaluate("() => new Promise((r) => setTimeout(r, 300))")
    esit('kilitli sıra / locked order', s.evaluate(OGELER_JS, ky), ['Z2', 'Z3', 'S2', 'Z1', 'S1', 'S3'])
    s.evaluate("""async (lid) => { const { op } = await import('/js/api.js'); await op('layer:update', { id: lid, patch: { locked: false } }); }""", ky)
    ortak.bekle(s, lambda: not blok(s, ky).evaluate('(n) => n.classList.contains("locked")'), ne='kilit açıldı / unlocked')

    # katmana bagli ulke ve il satirlari: blogun basinda ad sirasiyla, tutamaksiz; ipucu neden siralanmadigini soyler
    s.evaluate("""async (lid) => { const { op } = await import('/js/api.js');
      for (const code of ['TUR', 'ALB', 'TUR-4839']) await op('country:update', { code, patch: { layerId: lid } }); }""", ky)
    ulke = blok(s, ky).locator('.country-row')
    ortak.bekle(s, lambda: ulke.count() == 3, ne='ülke satırları / country rows')
    adlar = [x.strip() for x in ulke.locator('.item-title').all_inner_texts()]
    sirali = s.evaluate("async (a) => { const { localeCompare } = await import('/js/map.js'); return [...a].sort(localeCompare); }", adlar)
    esit('ülke satırları ad sırasıyla / country rows by name', adlar, sirali)
    esit('ülke satırında tutamak yok / no grip on country rows', ulke.locator('.drag-grip').count(), 0)
    if 'sıralanmaz' not in (ulke.first.get_attribute('title') or ''):
        raise SenaryoHatasi('ülke satırında neden yazmıyor / the country row does not say why')
    esit('ülkeler öğelerden önce / countries before items', s.evaluate(f"""(() => {{ const r = [...document.querySelectorAll('#layers-host .layer[data-layer="{ky}"] .item-row')];
      return r.findIndex((n) => !n.classList.contains('country-row')) === 3; }})()"""), True)

    # arama acikken: menu sonuk, nedeni ipucunda
    s.locator('#layers-host .layer-search').fill('KY')
    ortak.bekle(s, lambda: s.locator('#layers-host .layer[data-layer]').count() == 1, ne='arama süzdü / search filtered')
    satir(s, y['S1']).click(button='right')
    menu.wait_for()
    b0 = menu.locator('.menu-item').first
    if not b0.is_disabled() or 'arama' not in (b0.get_attribute('title') or '').lower():
        raise SenaryoHatasi('arama açıkken sıra menüsü / reorder menu while searching')
    s.keyboard.press('Escape')
    s.locator('#layers-host .layer-search').fill('')
    ortak.bekle(s, lambda: s.locator('#layers-host .layer[data-layer]').count() > 2, ne='arama temizlendi / search cleared')


def masa_uzun(o, s):
    """Acik ve uzun katmanin govdesinin alt yarisinda: yer o katmanin alti; cizgi panelin disinda, panelin alt kenarinda isaret."""
    ku = s.evaluate(UZUN_JS, 24)
    satirlar = s.locator(f'#layers-host .layer[data-layer="{ku}"] .item-row[data-id]')
    ortak.bekle(s, lambda: satirlar.count() == 24, ne='KU 24 öğe / KU 24 items')
    once = sira(s)
    if once[-1] != ku:
        raise SenaryoHatasi(f'KU sonda değil / KU is not last: {once[-3:]}')
    a = once[-2]
    # suruklenen katman daraltilir: basligi ile KU'nun basligi ust uste, KU'nun govdesi panelin altina tasar
    if blok(s, a).locator('.item-row').count():
        blok(s, a).locator('.layer-head .caret-btn').click()
        ortak.bekle(s, lambda: blok(s, a).locator('.item-row').count() == 0, ne='daraltıldı / collapsed')
    s.evaluate(f"""(() => {{ const p = document.getElementById('panel-layers');
      const h = document.querySelector('#layers-host .layer[data-layer="{a}"]');
      p.scrollTop += h.getBoundingClientRect().top - document.querySelector('#layers-host .layers-top').getBoundingClientRect().bottom - 8; }})()""")
    x, y = orta(tutamak(s, a).bounding_box())
    s.mouse.move(x, y)
    s.mouse.down()
    s.mouse.move(x, y + 12, steps=3)
    olc = s.evaluate(f"""(() => {{ const b = document.querySelector('#layers-host .layer[data-layer="{ku}"]');
      const r = b.getBoundingClientRect(); const h = b.firstChild.getBoundingClientRect();
      const p = document.getElementById('panel-layers').getBoundingClientRect();
      return {{ mid: (h.top + r.bottom) / 2, bottom: r.bottom, pb: p.bottom, pl: p.left, pr: p.right }}; }})()""")
    hedef_y = olc['pb'] - 60
    if not (olc['bottom'] > olc['pb'] + 20 and hedef_y > olc['mid']):
        raise SenaryoHatasi(f'KU paneli aşmıyor / KU does not overflow the panel: {olc}')
    s.mouse.move(x, hedef_y, steps=8)
    ortak.bekle(s, lambda: blok(s, ku).evaluate('(n) => n.classList.contains("ldrop-after")'), ms=3000, ne='KU altı / below KU')
    isaret = s.locator('.ldrop-float')
    ortak.bekle(s, lambda: isaret.count() == 1, ms=3000, ne='kenarda işaret / edge marker')
    k = isaret.bounding_box()
    metin = isaret.inner_text()
    if 'KU Uzun' not in metin or 'Altına' not in metin:
        raise SenaryoHatasi(f'işaret metni / marker text: {metin!r}')
    if not (olc['pl'] - 1 <= k['x'] and k['x'] + k['width'] <= olc['pr'] + 1 and k['y'] <= olc['pb'] + 1 and k['y'] > olc['pb'] - 60):
        raise SenaryoHatasi(f'işaret panelin alt kenarında değil / the marker is not at the panel bottom: {k} {olc}')
    o.ekran(s, '05-uzun-govde')
    s.mouse.up()
    ortak.bekle(s, lambda: sira(s)[-1] == a, ne='KU altına / below KU')
    esit('işaret kalktı / marker removed', isaret.count(), 0)


UZUN_AD = 'Çok uzun bir katman adı: Güney Lübnan hava savunma hattı ve lojistik'
KATMANLAR_JS = """async ([n, uzun]) => {
  const { op } = await import('/js/api.js');
  for (let i = 0; i < n; i++) await op('layer:create', { layer: { name: i === n - 1 ? uzun : 'KZ ' + String(i).padStart(2, '0'), visibility: { mode: 'public' } } });
}"""
ETIKET_JS = """() => { const n = document.querySelector('.follow-ghost'); if (!n) return null; const r = n.getBoundingClientRect();
  const sp = n.querySelector('span:not(.ico)'); const cs = getComputedStyle(n);
  return { left: r.left, right: r.right, top: r.top, h: r.height, vw: innerWidth, lh: parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.4,
    kisa: !!sp && sp.scrollWidth > sp.clientWidth + 1, metin: n.textContent }; }"""
GORUNUR_JS = """(lid) => { const h = document.querySelector(`#layers-host .layer[data-layer="${lid}"] > .layer-head`); if (!h) return false;
  const p = document.getElementById('panel-layers').getBoundingClientRect();
  const ust = document.querySelector('#layers-host .layers-top').getBoundingClientRect().bottom;
  const r = h.getBoundingClientRect(); return r.top >= Math.max(p.top, ust) - 1 && r.bottom <= p.bottom + 1; }"""
ODAK_JS = """() => { const a = document.activeElement; const h = a && a.closest && a.closest('.layer-head');
  const b = h && h.closest('.layer[data-layer]');
  return b ? { lid: b.dataset.layer, head: a === h, halka: getComputedStyle(a).outlineStyle !== 'none' } : null; }"""


def etiket_ekranda(s, ne, kisa=False):
    """Suruklenen katmanin ad etiketi ekranin icinde ve tek satir; kisa=True: uzun ad kisaltilmis."""
    e = s.evaluate(ETIKET_JS)
    if not e:
        raise SenaryoHatasi(f'{ne}: etiket yok / no drag label')
    if e['left'] < -0.5 or e['right'] > e['vw'] + 0.5 or e['top'] < -0.5:
        raise SenaryoHatasi(f'{ne}: etiket ekrandan taşıyor / the drag label overflows the screen: {e}')
    if e['h'] > e['lh'] * 1.8 + 12:
        raise SenaryoHatasi(f'{ne}: etiket iki satıra kırıldı / the drag label wraps: {e}')
    if kisa and not e['kisa']:
        raise SenaryoHatasi(f'{ne}: uzun ad kısaltılmadı / the long name is not shortened: {e}')
    if not e['metin'].startswith('Çok uzun'):
        raise SenaryoHatasi(f'{ne}: adın başı görünmüyor / the start of the name is missing: {e}')


UST_JS = "() => document.querySelector('#layers-host .layers-top').getBoundingClientRect().bottom"
EN_ALT_JS = "() => { const p = document.getElementById('panel-layers'); p.scrollTop = p.scrollHeight; return p.scrollTop; }"


def en_alt(s):
    """Paneli en alta kaydirir. Yeni katmanlarin gec gelen cizimi kaydirmayi geri alabilir: art arda sekiz yoklamada
    (en az ~200 ms) en altta ve ayni kalana kadar."""
    durum = {'son': None, 'ayni': 0}

    def altta():
        simdi = s.evaluate(EN_ALT_JS)
        durum['ayni'] = durum['ayni'] + 1 if simdi == durum['son'] else 0
        durum['son'] = simdi
        return durum['ayni'] >= 8
    ortak.bekle(s, altta, ms=5000, ne='panel en altta / the panel at the bottom')


def duran_kenar(s, ne, birak, foto=None):
    """Imlec ya da parmak ust kenarda duruyor (hareket yok). Kayma surukleme surdukce surer (once ~250 ms sonra, ~200 px'te
    kesiliyordu): liste 1500 px (ya da en uste kadar) kayar, surukleme surer. Sonra birak()."""
    pane = s.locator('#panel-layers')
    s0 = pane.evaluate('(n) => n.scrollTop')
    if s0 < 1500:
        raise SenaryoHatasi(f'{ne}: liste kısa / the list is short: {s0}')
    try:
        ortak.bekle(s, lambda: s0 - pane.evaluate('(n) => n.scrollTop') >= 1500, ms=15000,
                    ne=f'{ne}: duran imleçle kayma sürer / auto-scroll goes on with the pointer still')
        surukleniyor = s.evaluate("() => document.body.classList.contains('zm-layer-dragging') || !!document.querySelector('.follow-ghost')")
        if foto:
            foto()
    finally:
        birak()
    if not surukleniyor:
        raise SenaryoHatasi(f'{ne}: sürükleme bitti / the drag ended')


def masa_kenar(o, s):
    """Uzun listede son katman tutamaktan ust kenara getirilir ve imlec DURUR: liste kaymayi surdurur, Esc vazgecer."""
    s.evaluate(KATMANLAR_JS, [40, UZUN_AD])
    ortak.bekle(s, lambda: s.locator('#layers-host .layer[data-layer]').count() >= 44, ne='40 katman / 40 layers')
    once = sira(s)
    en_alt(s)
    x, y = orta(tutamak(s, once[-1]).bounding_box())
    ust = s.evaluate(UST_JS)
    s.mouse.move(x, y)
    s.mouse.down()
    s.mouse.move(x, y - 20, steps=3)
    ortak.bekle(s, lambda: s.evaluate("() => document.body.classList.contains('zm-layer-dragging')"), ms=3000, ne='masa: sürükleme başladı / drag started')
    s.mouse.move(x, ust + 8, steps=6)
    etiket_ekranda(s, 'masa: uzun ad / long name')
    duran_kenar(s, 'masa: katman', lambda: (s.keyboard.press('Escape'), s.mouse.up()), lambda: o.ekran(s, '06-kenar-duran'))
    esit('masa: Esc sonrası sıra / order after Esc', sira(s), once)


def telefon_kenar(o, t, ctx):
    """Telefonda parmak ust kenarda durur: katman tutamagi ve uzun katmanin son ogesinin tutamagi."""
    f = Parmak(ctx, t)
    once = sira(t)
    en_alt(t)
    gsel = f'#layers-host .layer[data-layer="{once[-1]}"] > .layer-head > .drag-grip'
    x0, y0 = orta(t.locator(gsel).bounding_box())
    ust = t.evaluate(UST_JS)
    f.bas(gsel, x0, y0)
    f.git(x0, y0, x0, ust + 8)
    ortak.bekle(t, lambda: t.locator('.follow-ghost').count() == 1, ms=3000, ne='telefon: katman etiketi / layer label')
    etiket_ekranda(t, 'telefon: uzun ad / long name', kisa=True)
    duran_kenar(t, 'telefon: katman', lambda: f.iptal(x0, ust + 8), lambda: o.ekran(t, '08-telefon-etiket'))
    ortak.bekle(t, lambda: not t.evaluate("() => document.body.classList.contains('zm-layer-dragging')"), ms=3000, ne='telefon: iptal / cancel')
    esit('telefon: iptal sonrası sıra / order after cancel', sira(t), once)
    # uzun katmanin (KU, 24 oge) son ogesi
    ku = t.evaluate("() => zorbyStore.view().layers.find((l) => l.name === 'KU Uzun').id")
    son = t.evaluate(f"""() => {{ const r = [...document.querySelectorAll('#layers-host .layer[data-layer="{ku}"] .item-row[data-id]')].at(-1);
      r.scrollIntoView({{ block: 'end' }}); return r.dataset.id; }}""")
    gsel = f'#layers-host .item-row[data-id="{son}"] > .drag-grip'
    ortak.kararli(t, lambda: t.locator(gsel).bounding_box(), ne='telefon: öğe tutamağı yerinde / item grip settled')
    x0, y0 = orta(t.locator(gsel).bounding_box())
    ust = t.evaluate(UST_JS)
    if y0 - ust < 300:
        raise SenaryoHatasi(f'telefon: öğe tutamağı üst kenara yakın / item grip too near the top: {y0} {ust}')
    f.bas(gsel, x0, y0)
    f.git(x0, y0, x0, ust + 8)
    duran_kenar(t, 'telefon: öğe', lambda: f.iptal(x0, ust + 8), lambda: o.ekran(t, '07-telefon-kenar-duran'))
    ortak.bekle(t, lambda: t.locator('.follow-ghost').count() == 0, ms=3000, ne='telefon: öğe iptal / item cancel')


def telefon(o, kx, ky):
    ctx, t, _ = o.baglam('telefon', kip='telefon')
    o.giris(t, 'kriz_masasi')
    kapat_bildirim(t)
    if t.evaluate("() => document.body.classList.contains('left-collapsed')"):
        t.locator('#left-toggle').tap()
    t.locator('#left-tabs [data-tab="layers"]').tap()
    g = tutamak(t, kx)
    g.scroll_into_view_if_needed()
    esit('tutamakta kaydırma kapalı / touch-action on the grip', g.evaluate('(n) => getComputedStyle(n).touchAction'), 'none')
    # tutamaga dokunmak menuyu acar
    g.tap()
    menu_sec(t, 'En üste taşı', dokun=True)
    ortak.bekle(t, lambda: sira(t)[0] == kx, ne='telefon: En üste taşı')
    kapat_bildirim(t)
    # tutamaktan dokunmatik surukleme: ikinci katman en ustteki KX'in basliginin ust kismina (en uste; KX ikinci siraya)
    once = sira(t)
    hedef = once[2]
    t.evaluate(f"""(() => {{ const p = document.getElementById('panel-layers');
      const h = document.querySelector('#layers-host .layer[data-layer="{kx}"]');
      p.scrollTop += h.getBoundingClientRect().top - document.querySelector('#layers-host .layers-top').getBoundingClientRect().bottom - 4; }})()""")
    f = Parmak(ctx, t)
    gsel = f'#layers-host .layer[data-layer="{once[1]}"] > .layer-head > .drag-grip'
    x0, y0 = orta(t.locator(gsel).bounding_box())
    hk = blok(t, kx).locator('.layer-head').bounding_box()
    y1 = hk['y'] + hk['height'] * 0.2
    if not (0 < y1 < y0 < t.viewport_size['height'] - 10):
        raise SenaryoHatasi(f'telefon: tutamak ekranda değil / the grip is off screen: {y0} {y1}')
    f.bas(gsel, x0, y0)
    f.git(x0, y0, x0, y1)
    ortak.bekle(t, lambda: blok(t, kx).evaluate('(n) => n.classList.contains("ldrop-before")'), ms=3000,
                ne='telefon: parmakla katman çizgisi / layer drop line under a finger')
    esit('telefon: sürükleme sürüyor / drag in progress', t.evaluate("() => document.body.classList.contains('zm-layer-dragging')"), True)
    f.kaldir(x0, y1)
    ortak.bekle(t, lambda: sira(t)[:3] == [once[1], kx, hedef], ne='telefon: katman sürükleme / layer drag')
    # oge: KY'de S3 tutamaktan Z2'nin ustune
    oge = t.evaluate(OGELER_JS, ky)
    ids = t.evaluate("""(lid) => Object.fromEntries(zorbyStore.raw.items.filter((i) => i.layerId === lid).map((i) => [i.title, i.id]))""", ky)
    t.evaluate(f"""document.querySelector('#layers-host .item-row[data-id="{ids['S2']}"]').scrollIntoView({{ block: 'center' }})""")
    sonuc = t.evaluate(DOKUN_SURUKLE_JS, [f'#layers-host .item-row[data-id="{ids["S3"]}"] > .drag-grip', f'#layers-host .item-row[data-id="{ids[oge[0]]}"]', 0.2])
    esit('öğe tutamağı bulundu / item grip found', sonuc != 'yok', True)
    esit('öğe tutamağında kaydırma kapalı / touch-action on the item grip', t.locator(f'#layers-host .item-row[data-id="{ids["S3"]}"] > .drag-grip').evaluate('(n) => getComputedStyle(n).touchAction'), 'none')
    ortak.bekle(t, lambda: t.evaluate(OGELER_JS, ky)[0] == 'S3', ne='telefon: öğe sürükleme / item drag')
    o.ekran(t, '04-telefon')
    # oge suruklenirken satir yeniden kurulur (baslik degisti; ikinci masanin yamasi gibi): parmak kalkinca surukleme temiz biter
    kapat_bildirim(t)
    oge = t.evaluate(OGELER_JS, ky)
    t.evaluate(f"""document.querySelector('#layers-host .item-row[data-id="{ids[oge[2]]}"]').scrollIntoView({{ block: 'center' }})""")
    gsel = f'#layers-host .item-row[data-id="{ids["S3"]}"] > .drag-grip'
    x0, y0 = orta(t.locator(gsel).bounding_box())
    son = satir(t, ids[oge[-1]]).bounding_box()
    y1 = son['y'] + son['height'] * 0.8
    t.evaluate('(s) => { document.querySelector(s).__eski = 1; }', gsel)
    f.bas(gsel, x0, y0)
    f.git(x0, y0, x0, (y0 + y1) / 2, adim=3)
    ortak.bekle(t, lambda: t.locator('.follow-ghost').count() == 1, ms=3000, ne='telefon: öğe etiketi / item ghost')
    t.evaluate("""async (id) => { const { op } = await import('/js/api.js'); await op('item:update', { id, patch: { title: 'S3 yeni' } }); }""", ids['S3'])
    ortak.bekle(t, lambda: t.evaluate('(s) => !!document.querySelector(s) && document.querySelector(s).__eski !== 1', gsel), ms=5000,
                ne='telefon: satır yeniden kuruldu / the row was rebuilt')
    son = satir(t, ids[oge[-1]]).bounding_box()
    y1 = son['y'] + son['height'] * 0.8
    f.git(x0, (y0 + y1) / 2, x0, y1, adim=3)
    f.kaldir(x0, y1)
    ortak.bekle(t, lambda: t.evaluate(OGELER_JS, ky) == oge[1:] + ['S3 yeni'], ne='telefon: yeniden kurulan satır taşındı / rebuilt row moved')
    esit('telefon: etiket kalktı / ghost removed', t.locator('.follow-ghost').count(), 0)
    esit('telefon: liste sürüklemede değil / list not dragging', t.evaluate("() => document.querySelector('#layers-host .layer-list').classList.contains('dragging')"), False)
    tas = t.evaluate(TASMA_JS)
    if tas['panel'] > 1 or tas['heads']:
        raise SenaryoHatasi(f'telefonda panel taşıyor / the panel overflows on the phone: {tas}')
    telefon_kenar(o, t, ctx)


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    kapat_bildirim(masa)
    kur = masa.evaluate(KUR_JS)
    kx, ky = kur['kx'], kur['ky']
    masa.locator('#left-tabs [data-tab="layers"]').click()
    tutamak(masa, ky).wait_for()
    masa_katman(o, masa, kx, ky)
    masa_oge(o, masa, kx, ky)
    masa_uzun(o, masa)
    masa_kenar(o, masa)
    masa_izle(o, masa)

    _, dar, _ = o.baglam('masa1366', boyut=(1366, 768))
    o.giris(dar, 'kriz_masasi')
    dar.locator('#left-tabs [data-tab="layers"]').click()
    tutamak(dar, ky).wait_for()
    tas = dar.evaluate(TASMA_JS)
    if tas['panel'] > 1 or tas['heads']:
        raise SenaryoHatasi(f'1366 px panel taşıyor / the panel overflows at 1366 px: {tas}')

    telefon(o, kx, ky)

    _, delege, _ = o.baglam('delege')
    o.giris(delege, 'savunma_bakani')
    delege.locator('#left-tabs [data-tab="layers"]').click()
    blok(delege, kx).wait_for()
    esit('delegede tutamak yok / no grip for delegates', delege.locator('#layers-host .drag-grip').count(), 0)
    esit('delege katman sırası masa ile aynı göreli / delegate order', [x for x in sira(delege) if x in (kx, ky)],
         [x for x in sira(masa) if x in (kx, ky)])


SENARYO = dict(ad='s65', baslik=('Katman sırası', 'Layer order'), kos=kos)
