# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s64: yan yana acilmis birlikler (v49 kol H)
#  - 3, 7 ve 12 birlikli yigin: suruklenen ikon birakilan yerde kalir, kayit ayni yerdedir (en cok 1 px); iki secili birlik birlikte de
#  - alindigi yere (bir piksel oteye ya da tam tutuldugu piksele) birakilan ya da Esc ile kesilen surukleme kaydi degistirmez; parmakla ayni
#  - surukleme surerken oteki masa baska bir birligi ya da eldekinin kendisini degistirir: birakilan piksel yine kayda gecer
#  - komutanlik agacinda taraf ve komutanlik adi sozcuk ortasindan bolunmez (290 px panel, iki dil)
#  - olcum, hangi ikona basilirsa basilsin birligin kayitli yerinden baslar
#  - savas sonucu uygulaninca harita yalniz uygulayan masada savasa gider; oteki masada yarim cizim ve harita yerinde, "Göster" goturur
#  - komutanliga bagli birlik, komutanligin kendisi ya da ikisi birlikte suruklenirken bag cizgisi, halka ve seviye rozeti ikonla (birlikte
#    suruklemede hayaletle) gider; Esc'te ve reddedilince eski yerine doner; 180 meridyeninin otesinde de (v50 kol C)
import ortak
from ortak import SenaryoHatasi

YER = [26.5, 30.5]
GIT_JS = "([la, ln, z]) => { import('/js/map.js').then((m) => { m.getMap().setView([la, ln], z, { animate: false }); }); }"
NEREDE_JS = "() => import('/js/map.js').then((m) => { const c = m.getMap().getCenter(); return [c.lat.toFixed(2), c.lng.toFixed(2), m.getMap().getZoom()].join(' '); })"
SEC_JS = "(ids) => { if (ids.length > 1) zorbyStore.selectMany(ids); else zorbyStore.select(ids.length ? { kind: 'item', id: ids[0] } : null); }"
OLC_JS = """(ids) => Promise.all([import('/js/render.js'), import('/js/map.js')]).then(([r, mm]) => { const m = mm.getMap(); const k = m.getContainer().getBoundingClientRect();
  return ids.map((id) => { const e = r.itemEntryForTest(id); if (!e || !e.main.getElement()) return { acik: false }; const n = e.main.getElement().getBoundingClientRect(); const c = zorbyStore.rawItem(id).geometry.coordinates;
    const q = m.latLngToContainerPoint([c[1], c[0]]); return { ikon: [n.left + n.width / 2, n.top + n.height / 2], kayit: [q.x + k.left, q.y + k.top], acik: !!e.apart, yer: c.join(',') }; }); })"""
# Agac satirlarinin adi, ekrandaki satirlariyla (harf konumundan)
AD_JS = """() => [...document.querySelectorAll('.cmd-party .cmd-name, .cmd-cmd .cmd-name')].map((e) => { const r = document.createRange(); const x = e.firstChild; const out = []; let son = null;
  for (let i = 0; i < x.data.length; i++) { r.setStart(x, i); r.setEnd(x, i + 1); const k = r.getBoundingClientRect(); if (!k.width) continue; if (son === null || Math.abs(k.top - son) > 6) { out.push(''); son = k.top; } out[out.length - 1] += x.data[i]; }
  return [x.data, out.map((y) => y.trim())]; })"""
# Verilen noktalara (ikon ya da hayalet) en yakin halka, cizgi ucu ve rozetin uzakligi; ekranda cizilenden olculur. Suruklerken bunlar
# tuvaldedir: halka ikonun cevresindeki beyaz piksellerden, cizgi ucu merkezdeki cizgi renginden okunur (0 ya da 9999)
BAG_JS = """(ids) => { const uc = (sec) => [...document.querySelectorAll(sec)].flatMap((p) => { const m = p.getScreenCTM(); const n = (p.getAttribute('d') || '').match(/-?[0-9.]+/g) || []; const out = [];
    for (let i = 0; i + 1 < n.length; i += 2) { const q = new DOMPoint(+n[i], +n[i + 1]).matrixTransform(m); out.push([q.x, q.y]); } return out; });
  const orta = (n) => { const r = n.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const halka = uc('path.zm-cmd-ring'); const cizgi = uc('path.zm-cmd-line'); const hayalet = [...document.querySelectorAll('.zm-multi-ghost-dot')].map(orta);
  const en = (l, p) => Math.round(Math.min(9999, ...l.map((q) => Math.hypot(q[0] - p[0], q[1] - p[1]))));
  const t = document.querySelector('canvas.zm-cmd-drag'); const g = t && t.getContext('2d'); const k = t && t.getBoundingClientRect(); const kat = t && t.width / k.width;
  const renk = (x, y) => [...g.getImageData(Math.round((x - k.left) * kat), Math.round((y - k.top) * kat), 1, 1).data];
  const beyaz = (p) => [...Array(16)].filter((_, i) => { const c = renk(p[0] + 20 * Math.cos(i / 16 * 6.2832), p[1] + 20 * Math.sin(i / 16 * 6.2832)); return c[3] > 200 && c[0] > 200; }).length >= 11;
  const uclu = (p) => [-1, 0, 1].some((x) => [-1, 0, 1].some((y) => { const c = renk(p[0] + x, p[1] + y); return c[3] > 150 && Math.abs(c[0] - 100) < 40 && Math.abs(c[2] - 139) < 40; }));
  return import('/js/render.js').then((r) => { const say = (p, id) => { const b = document.querySelector('.zm-cmd-badge[data-id="' + id + '"]'); return { halka: Math.min(en(halka, p), t && beyaz(p) ? 0 : 9999), cizgi: Math.min(en(cizgi, p), t && uclu(p) ? 0 : 9999), tuval: !!t, rozet: b ? orta(b).map((x, i) => Math.round(x - p[i])) : null }; };
    return { yer: ids.map((id) => orta(r.itemEntryForTest(id).main.getElement())), ikon: ids.map((id) => say(orta(r.itemEntryForTest(id).main.getElement()), id)), hayalet: hayalet.map((p, i) => say(p, ids[i])) }; }); }"""
RAPOR_JS = "(id) => { import('/js/battle.js').then((b) => { b.openReport(id); }); }"


def yakin(a, b, pay=1.6):
    return abs(a[0] - b[0]) <= pay and abs(a[1] - b[1]) <= pay


def git(s, z, boylam=27.5, enlem=30.5):
    s.evaluate(GIT_JS, [enlem, boylam, z])


def acildi(s, ids, en_az=None):
    """Yigindaki acilmis ikonlar: [(kimlik, olcu)], soldan saga."""
    ortak.bekle(s, lambda: sum(x['acik'] for x in s.evaluate(OLC_JS, ids)) >= (en_az or len(ids)), ne='yan yana açılma / spread side by side')
    olcu = ortak.kararli(s, lambda: s.evaluate(OLC_JS, ids), ne='duran ikonlar / settled icons')
    return sorted(((i, x) for i, x in zip(ids, olcu) if x['acik']), key=lambda q: q[1]['ikon'][0])


def surukle(s, bas, son, birak=True):
    s.mouse.move(*bas)
    s.mouse.down()
    s.mouse.move((bas[0] + son[0]) / 2, (bas[1] + son[1]) / 2, steps=5)
    s.mouse.move(*son, steps=5)
    if birak:
        s.mouse.up()


def birakildi(s, kimlik, hedef, ne):
    def tamam():
        x = s.evaluate(OLC_JS, [kimlik])[0]
        return yakin(x['ikon'], hedef) and (x['acik'] or yakin(x['kayit'], hedef))
    try:
        ortak.bekle(s, tamam, ms=4000, ne=ne)
    except Exception as e:
        raise SenaryoHatasi(f'{ne}: {hedef}, görülen / seen {s.evaluate(OLC_JS, [kimlik])[0]}') from e


def masa(o, yigin, hedef):
    _, s, _ = o.baglam('masa')
    o.giris(s, 'kriz_masasi')
    for n, z in ((3, 7), (7, 6), (12, 6)):  # petegin (7, 12) ortasindaki ikon acilmaz
        ids = yigin[n]
        git(s, z, YER[0] + 1, YER[1] + {3: 0, 7: 4, 12: -4}[n])
        sag, a = acildi(s, ids, n if n < 7 else n - 1)[-1]
        s.evaluate(SEC_JS, [sag])
        # vazgecme: yerine birakma (hizli ve yavas donus) ve Esc
        for pay, adim in ((1, 4), (0, 1), (0, 6)):
            surukle(s, a['ikon'], (a['ikon'][0] - 90, a['ikon'][1] + 60), birak=False)
            s.mouse.move(a['ikon'][0] + pay, a['ikon'][1] + pay, steps=adim)
            s.mouse.up()
        surukle(s, a['ikon'], (a['ikon'][0] - 90, a['ikon'][1] + 60), birak=False)
        s.keyboard.press('Escape')
        s.mouse.up()
        b = ortak.kararli(s, lambda: s.evaluate(OLC_JS, [sag]), ne='vazgeçilen sürükleme / abandoned drag')[0]
        if a['yer'] != b['yer'] or not yakin(a['ikon'], b['ikon']):
            raise SenaryoHatasi(f'{n}: vazgeçilen sürükleme / abandoned drag {a} {b}')
        s.evaluate(SEC_JS, [sag])
        son = (a['ikon'][0] - 150, a['ikon'][1] + 70)
        surukle(s, a['ikon'], son)
        birakildi(s, sag, son, f'{n} birlikli yığın / stack of {n}')
        s.evaluate(SEC_JS, [])
    (bir, _), *_, (iki, x) = acildi(s, yigin[12], 8)
    s.evaluate(SEC_JS, [bir, iki])
    son = (x['ikon'][0] - 120, x['ikon'][1] - 90)
    surukle(s, x['ikon'], son)
    birakildi(s, iki, son, 'iki birlik birlikte / two units together')
    s.evaluate(SEC_JS, [])

    git(s, 9, 27.1)
    h = s.evaluate(OLC_JS, [hedef])[0]['ikon']
    okunan = set()
    for _, k in acildi(s, yigin[3], 2):
        s.locator('#map').focus()
        s.keyboard.press('r')
        ortak.bekle(s, lambda: s.evaluate('() => zorbyStore.tool') == 'ruler', ne='ölçüm aracı / the ruler')
        s.mouse.click(k['ikon'][0] + 8, k['ikon'][1] + 8)
        ortak.bekle(s, lambda: s.locator('.leaflet-zMeasure-pane path').count() > 0, ne='ilk nokta / first point')
        s.mouse.click(*h)
        t = s.locator('.zm-measure-label.total span')
        t.wait_for()
        okunan.add(t.inner_text())
        s.keyboard.press('Escape')
        s.keyboard.press('Escape')
    if len(okunan) != 1:
        raise SenaryoHatasi(f'ölçüm ikona göre değişiyor / the distance depends on the icon: {okunan}')
    return s


def bagli_mi(s, ids, ne, rozet=None, nerede='ikon'):
    def oku():
        x = s.evaluate(BAG_JS, ids)[nerede]
        return len(x) == len(ids) and all(q['halka'] <= 2 and q['cizgi'] <= 2 for q in x) and (rozet is None or yakin(x[0]['rozet'], rozet, 2))
    try:
        ortak.bekle(s, oku, ms=3000, ne=ne)
    except Exception as e:
        raise SenaryoHatasi(f'{ne}: {s.evaluate(BAG_JS, ids)}, rozet / badge {rozet}') from e


def bag(o, s, komut, bagli, tek, uzak):
    git(s, 7, 41, 26)
    s.evaluate(SEC_JS, [komut])
    ortak.kararli(s, lambda: s.evaluate(BAG_JS, [komut, bagli, tek]), ne='duran bağlar / settled links')
    bagli_mi(s, [komut, bagli, tek], 'bağlar / links')
    rozet = s.evaluate(BAG_JS, [komut])['ikon'][0]['rozet']
    for kim in (bagli, tek, komut):  # bagli: yan yana acilmis yigindan
        s.evaluate(SEC_JS, [kim])
        bak = [komut, kim] if kim != komut else [komut]
        a = ortak.kararli(s, lambda: s.evaluate(BAG_JS, bak), ne='seçili ikon / selected icon')['yer'][-1]
        surukle(s, a, (a[0] - 70, a[1] - 60), birak=False)
        bagli_mi(s, bak, 'sürüklerken / while dragging', rozet)
        if kim == tek:
            o.ekran(s, 'bag-surukle')
        s.keyboard.press('Escape')
        s.mouse.up()
        s.evaluate(SEC_JS, [kim])
        bagli_mi(s, bak, 'Esc sonrası / after Esc', rozet)
        if s.locator('canvas.zm-cmd-drag').count():
            raise SenaryoHatasi('vazgeçince tuval kaldı / the canvas stayed after giving up')
        surukle(s, a, (a[0] - 40, a[1] - 90))
        bagli_mi(s, bak, 'bırakınca / after the drop', rozet)
    # birlikte: hayaletin noktalari
    s.evaluate(SEC_JS, [komut, tek])
    a = ortak.kararli(s, lambda: s.evaluate(BAG_JS, [komut, tek]), ne='seçili ikonlar / selected icons')['yer'][1]
    surukle(s, a, (a[0] + 80, a[1] + 50), birak=False)
    bagli_mi(s, [komut, tek], 'birlikte sürüklerken / dragging together', rozet, 'hayalet')
    o.ekran(s, 'bag-birlikte')
    s.keyboard.press('Escape')
    s.mouse.up()
    bagli_mi(s, [komut, tek], 'birlikte Esc / Esc together', rozet)
    surukle(s, a, (a[0] + 80, a[1] + 50))
    bagli_mi(s, [komut, tek], 'birlikte bırakınca / dropped together', rozet)
    # 180 meridyeninin otesi
    git(s, 6, 179, 10)
    s.evaluate(SEC_JS, [uzak[1]])
    a = ortak.kararli(s, lambda: s.evaluate(BAG_JS, uzak), ne='meridyendeki ikonlar / icons at the meridian')['yer'][1]
    surukle(s, a, (a[0] + 60, a[1] + 70), birak=False)
    bagli_mi(s, uzak, '180 ötesinde / beyond 180')
    s.mouse.up()
    bagli_mi(s, uzak, '180 ötesinde bırakınca / dropped beyond 180')
    s.evaluate(SEC_JS, [])


def yama_ortasi(o, s, d, kimlik, uzak):
    git(s, 6, 30, 23)
    s.evaluate(SEC_JS, [kimlik])
    for k, (hedef, ad) in enumerate(((uzak, 'Uzak'), (kimlik, 'Elde'))):
        a = ortak.kararli(s, lambda: s.evaluate(OLC_JS, [kimlik]), ne='seçili ikon / selected icon')[0]['ikon']
        surukle(s, a, (a[0] + 60, a[1] + 40), birak=False)
        d.evaluate("([id, title]) => import('/js/api.js').then((m) => m.op('item:update', { id, patch: { title } }))", [hedef, f'{ad} {k}'])
        ortak.bekle(s, lambda: s.evaluate('(id) => zorbyStore.rawItem(id).title', hedef) == f'{ad} {k}', ne='öteki masanın yaması / the patch of the other desk')
        son = (a[0] + 110, a[1] + 70)
        s.mouse.move(*son, steps=4)
        s.mouse.up()
        birakildi(s, kimlik, son, f'yama ortasında sürükleme / dragging through a patch ({ad})')
    s.locator('.zm-item-title', has_text='Elde 1').wait_for(state='attached')
    s.evaluate(SEC_JS, [])


def agac(o):
    for dil in ('tr', 'en'):
        ctx, s, _ = o.baglam(f'agac-{dil}', dil=dil, boyut=(1100, 768))
        o.giris(s, 'kriz_masasi')
        s.locator('.cmd-party', has_text='Azerbaycan').scroll_into_view_if_needed()
        adlar = ortak.kararli(s, lambda: s.evaluate(AD_JS), ne='komutanlık ağacı / command tree')
        if len(adlar) < 8:
            raise SenaryoHatasi(f'ağaç eksik / the tree is incomplete: {adlar}')
        bolunen = [(ad, satir) for ad, satir in adlar if ' '.join(satir) != ad]
        if bolunen:
            raise SenaryoHatasi(f'{dil}: sözcük ortasından bölünen ad / a name broken inside a word: {bolunen}')
        ctx.close()


def iki_masa(o, s, rapor, kimlik, uzak):
    _, d, _ = o.baglam('masa2', dil='en', tema='light')
    o.giris(d, 'kriz_masasi')
    yama_ortasi(o, s, d, kimlik, uzak)
    git(d, 8, 32.6, 35)
    d.locator('#toolbar [data-tool="line"]').click()
    ortak.bekle(d, lambda: d.evaluate('() => zorbyStore.tool') == 'line', ne='çizgi aracı / the line tool')
    for p in ((520, 330), (580, 380), (650, 350)):
        d.mouse.click(*p)
    ortak.bekle(d, lambda: d.locator('.leaflet-zMeasure-pane .marker-icon:not(.cursor-marker)').count() >= 3, ne='yarım çizgi / half a line')
    once = d.evaluate(NEREDE_JS)
    bu = s.evaluate(NEREDE_JS)
    s.evaluate(RAPOR_JS, rapor)
    s.locator('.rep-apply').click()
    bant = d.locator('.fx-banner')
    bant.wait_for()
    ortak.bekle(s, lambda: s.evaluate(NEREDE_JS) != bu, ne='uygulayan masa savaşa gitti / the applying desk went to the battle')
    ortak.bekle(d, lambda: '1/1' in bant.inner_text(), ne='salvo sürüyor / the salvo is playing')
    simdi, arac = ortak.kararli(d, lambda: d.evaluate(NEREDE_JS), ne='duran harita / settled map'), d.evaluate('() => zorbyStore.tool')
    if simdi != once or arac != 'line':
        raise SenaryoHatasi(f'öteki masanın haritası kaydı / the map of the other desk moved: {once} -> {simdi}, {arac}')
    bant.get_by_role('button', name='Show').click()
    ortak.bekle(d, lambda: d.evaluate(NEREDE_JS) != once, ne='Göster götürdü / Show went there')


def telefon(o, ids, komut, tek):
    ctx, s, _ = o.baglam('telefon', kip='telefon', boyut=(375, 812))
    o.giris(s, 'kriz_masasi')
    s.evaluate("() => document.body.classList.add('left-collapsed')")
    git(s, 6, YER[0], YER[1] - 0.9)  # alt sayfanin ve bildirimin ustunde
    sag = acildi(s, ids, 4)[-1][0]
    s.evaluate(SEC_JS, [sag])
    a = ortak.kararli(s, lambda: s.evaluate(OLC_JS, [sag]), ne='seçili ikon / selected icon')[0]['ikon']
    c = ctx.new_cdp_session(s)
    son = (a[0] - 90, a[1] - 60)
    c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': a[0], 'y': a[1]}]})
    for k in range(1, 9):
        c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': a[0] - 90 * k / 8, 'y': a[1] - 60 * k / 8}]})
    c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    birakildi(s, sag, son, 'parmakla sürükleme / dragging with a finger')
    # v50: komutanliga bagli birlik parmakla; bag ikonla gider
    yer = s.evaluate('(id) => zorbyStore.rawItem(id).geometry.coordinates', tek)
    git(s, 6, yer[0], yer[1] - 1.5)
    s.evaluate(SEC_JS, [tek])
    a = ortak.kararli(s, lambda: s.evaluate(BAG_JS, [komut, tek]), ne='seçili ikon / selected icon')['yer'][1]
    c.send('Input.dispatchTouchEvent', {'type': 'touchStart', 'touchPoints': [{'x': a[0], 'y': a[1]}]})
    for k in range(1, 9):
        c.send('Input.dispatchTouchEvent', {'type': 'touchMove', 'touchPoints': [{'x': a[0] - 8 * k, 'y': a[1] - 5 * k}]})
    bagli_mi(s, [komut, tek], 'parmakla sürüklerken / while dragging with a finger')
    o.ekran(s, 'bag-parmak')
    c.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})
    bagli_mi(s, [komut, tek], 'parmak kalkınca / after the finger lifts')


def kos(o):
    mavi, kirmizi, kat, top = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Mavi 64', 'color': '#2563eb', 'faction': {}},
        {'kind': 'party:create', 'name': 'Kırmızı 64', 'color': '#c2410c', 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Yığın 64', 'visibility': {'mode': 'public'}}},
        {'kind': 'unitType:create', 'unitType': {'name': 'Topçu 64', 'category': 'artillery', 'rangeKm': 60}},
    ]})

    def birlik(adi, taraf, boylam, enlem):
        return {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat['layer']['id'], 'title': adi, 'factionId': taraf['faction']['id'], 'icon': {'key': 'zm:artillery'},
                                                'geometry': {'type': 'Point', 'coordinates': [boylam, enlem]}, 'forces': [{'typeId': top['unitType']['id'], 'count': 50}]}}
    istek = [birlik(f'Y{n}-{i}', mavi, YER[0], YER[1] + d) for n, d in ((3, 0), (7, 4), (12, -4)) for i in range(n)]
    out = [x['item']['id'] for x in o.hazirla('islemler', {'islemler': [*istek, birlik('Hedef 64', kirmizi, 27.0, YER[1]), birlik('Vuran 64', mavi, 27.0, YER[1] + 0.4),
                                                                               birlik('Tasinan 64', mavi, 29.5, 23.5), birlik('Uzak 64', mavi, 31.5, 22.0)]})]
    yigin = {3: out[:3], 7: out[3:10], 12: out[10:22]}
    r = o.hazirla('islemler', {'islemler': [{'kind': 'battle:strike', 'shooters': [out[23]], 'target': out[22], 'posture': 'prepared', 'salvos': 1, 'force': True}]})
    s = masa(o, yigin, out[22])
    u = [x['item']['id'] for x in o.hazirla('islemler', {'islemler': [*(birlik(f'Bag {i}', mavi, 41.5, 26) for i in range(3)), birlik('Bag tek', mavi, 40.2, 24.8), birlik('Bag uzak', mavi, -179.5, 10)]})]
    k = [x['id'] for x in o.hazirla('islemler', {'islemler': [
        {'kind': 'command:create', 'level': 'corps', 'title': 'Bağ kolordu', 'item': birlik('', mavi, 40, 26.6)['item'], 'members': [u[0], u[3]]},
        {'kind': 'command:create', 'level': 'corps', 'title': 'Bağ uzak kolordu', 'item': birlik('', mavi, 178, 10)['item'], 'members': [u[4]]}]})]
    bag(o, s, k[0], u[0], u[3], [k[1], u[4]])
    baglar = (k[0], u[3])
    iki_masa(o, s, r[0]['battle']['id'], out[24], out[25])
    for k, ad in enumerate(('Yunanistan', 'Azerbaycan')):
        p = o.hazirla('islemler', {'islemler': [{'kind': 'party:create', 'name': ad, 'color': '#2563eb', 'faction': {}}]})[0]
        u = [x['item']['id'] for x in o.hazirla('islemler', {'islemler': [birlik(f'{ad} {i}', p, 20 + k + i / 10, 44) for i in range(10)]})]
        for i in range(k + 1):
            o.hazirla('islemler', {'islemler': [{'kind': 'command:create', 'level': 'corps', 'title': f'Komutanlık {i}', 'item': birlik('', p, 20 + k + i, 45)['item'], 'members': u[i::k + 1]}]})
    agac(o)
    if ortak.MOTOR == 'chromium':  # parmak olaylari CDP ile
        telefon(o, yigin[7], *baglar)


SENARYO = dict(ad='s64', baslik=('Yan yana açılan birlikler', 'Units spread side by side'), kos=kos)
