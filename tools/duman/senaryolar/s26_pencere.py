# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s26: taraf penceresi klavyede ve yavas
# baglantida (v24 duzeltme 1. gecis: K1, K2, K4, K7, G-2, G-3, G-8; dogrulama: V-1, V-2). Tab ile her denetime ulasilir (iliskiler ve Gelismis acik);
# sunucunun yaniti tutulurken Enter'la girilen adlar karismaz; hesap menusu ve Renkler listesi ekrana sigar.
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

ADLAR = ('Iraz3q', 'Omaz3q', 'Peru3q', 'Laos3q')
ODAK = "() => (document.activeElement && document.activeElement.dataset && document.activeElement.dataset.field) || ''"
DURAKLAR = """() => [...document.querySelectorAll('#modal-root :is(button, input, select, textarea, summary)')]
  .filter((e) => !e.disabled && e.getAttribute('tabindex') !== '-1' && !(e.type === 'radio' && !e.checked) && e.dataset.field && e.checkVisibility())
  .map((e) => e.dataset.field)"""


def odakta(m, alan):
    ortak.bekle(m, lambda: m.evaluate(ODAK) == alan, ne=f'odak {alan}')


def alan(m, ad_):
    return m.locator(sec('taraf_alan', alan=ad_))


def kos(o):
    _, masa, _ = o.baglam('masa')
    tut = {'acik': False, 'bekleyen': []}

    def yuva(ws):
        sunucu = ws.connect_to_server()
        # sunucudan istemciye giden cerceveler istenince tutulur; istemciden gidenler hep gecer
        sunucu.on_message(lambda m: tut['bekleyen'].append((ws, m)) if tut['acik'] else ws.send(m))

    masa.route_web_socket('**/socket.io/**', yuva)
    o.giris(masa, 'kriz_masasi')
    masa.locator(sec('sekme', ad='profiles')).click()

    # 1. Tab ve Shift+Tab: iliskiler ve Gelismis acikken her durak, pencerenin disina cikmadan
    masa.locator(S['taraf_ekle']).click()
    odakta(masa, 'np.name')
    masa.evaluate("() => document.querySelectorAll('#modal-root details').forEach((d) => { d.open = true; })")
    ortak.bekle(masa, lambda: masa.locator('#modal-root .party-rel').count() > 0, ne='ilişki satırları')
    hepsi = masa.evaluate(DURAKLAR)
    for tus in ('Tab', 'Shift+Tab'):
        gorulen = set()
        for _ in range(2 * len(hepsi) + 10):
            masa.keyboard.press(tus)
            gorulen.add(masa.evaluate(ODAK))
        eksik = [x for x in hepsi if x not in gorulen]
        if eksik:
            raise SenaryoHatasi(f'{tus} ile ulaşılmayan / not reached by {tus}: {eksik}')
        if not masa.evaluate("() => !!document.activeElement.closest('#modal-root')"):
            raise SenaryoHatasi('odak pencereden çıktı / focus left the dialog')
    masa.keyboard.press('Escape')
    masa.locator(S['pencere']).wait_for(state='detached')

    # 2. yanit gecikirken hizli Enter: adlar ve kullanici adlari karismaz
    masa.locator(S['taraf_ekle']).click()
    odakta(masa, 'np.name')
    tut['acik'] = True
    for isim in ADLAR:
        masa.keyboard.type(isim)
        masa.keyboard.press('Enter')
    masa.keyboard.type('Yar')
    ortak.bekle(masa, lambda: len(tut['bekleyen']) > 0, ne='tutulan yanıt')
    tut['acik'] = False
    for ws, m in tut['bekleyen']:
        ws.send(m)
    tut['bekleyen'] = []
    ortak.bekle(masa, lambda: str(len(ADLAR)) in masa.locator(S['taraf_pencere_alt']).inner_text(), ne='hepsi eklendi')
    if alan(masa, 'np.name').input_value() != 'Yar':
        raise SenaryoHatasi('yazılmakta olan ad kayboldu / the name being typed was lost')
    alan(masa, 'np.name').fill('')
    alan(masa, 'np.add').click()
    odakta(masa, 'kart.kopyala')
    satirlar = masa.locator(S['taraf_kart_satiri']).all_inner_texts()
    for isim, satir in zip(ADLAR, satirlar):
        if isim not in satir or isim.lower() not in satir:
            raise SenaryoHatasi(f'ad karıştı / a name was mixed up: {satirlar}')
        o.ek_sifreler.append(satir.split()[-1])
    if len(satirlar) != len(ADLAR):
        raise SenaryoHatasi(f'taraf sayısı / party count: {len(satirlar)}')

    # 3. kopyalanmamis sifre varken sayfa kapanirken sorulur; kart kapaninca bildirim Ctrl+Z'yi soyler
    sor = "() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; }"
    ortak.bekle(masa, lambda: masa.evaluate(sor), ne='kapatma sorusu')
    alan(masa, 'kart.kapat').click()
    masa.locator(S['pencere']).wait_for(state='detached')
    masa.locator('#toast-root .party-toast').filter(has_text='Ctrl+Z').wait_for()

    # 4. hesap menusunun dosya grubu acilinca menu ekranda kalir, dugmesini ortmez
    masa.locator(S['kullanici_dugmesi']).click()
    masa.locator(S['menu_grubu']).click()
    k = masa.evaluate("""() => { const m = document.querySelector('div.menu-pop').getBoundingClientRect();
      return { sag: innerWidth - m.right, sol: m.left, ust: m.top - document.querySelector('#user-menu .user-btn').getBoundingClientRect().bottom }; }""")
    if k['sag'] < 8 or k['sol'] < 8 or k['ust'] < 0:
        raise SenaryoHatasi(f'hesap menüsü taşıyor / the account menu overflows: {k}')
    masa.keyboard.press('Escape')

    # 5. "Ekle ve bitir" surerken siraya giren ad dusmez (V-2)
    def birak():
        tut['acik'] = False
        for ws, m in tut['bekleyen']:
            ws.send(m)
        tut['bekleyen'] = []

    def kartlar(isimler):
        alan(masa, 'kart.kopyala').wait_for()
        satir = masa.locator(S['taraf_kart_satiri']).all_inner_texts()
        if len(satir) != len(isimler) or any(a not in x for a, x in zip(isimler, satir)):
            raise SenaryoHatasi(f'kartlar / cards: {satir}')
        sifre = [x.split()[-1] for x in satir]
        o.ek_sifreler.extend(sifre)
        if len(set(sifre)) != len(sifre):
            raise SenaryoHatasi('iki tarafın şifresi aynı / two parties share a password')
        alan(masa, 'kart.kapat').click()
        masa.locator(S['pencere']).wait_for(state='detached')

    masa.locator(S['taraf_ekle']).click()
    odakta(masa, 'np.name')
    tut['acik'] = True
    masa.keyboard.type('Alfa3q')
    alan(masa, 'np.add').click()
    ortak.bekle(masa, lambda: alan(masa, 'np.name').input_value() == '', ne='gönderilen ad kutudan çıktı')
    alan(masa, 'np.name').click()
    masa.keyboard.type('Beta3q')
    masa.keyboard.press('Enter')
    ortak.bekle(masa, lambda: len(tut['bekleyen']) > 0, ne='tutulan yanıt')
    birak()
    ortak.bekle(masa, lambda: '2' in masa.locator(S['taraf_pencere_alt']).inner_text(), ne='ikisi de eklendi')
    alan(masa, 'np.add').click()
    kartlar(('Alfa3q', 'Beta3q'))

    # 6. yanit gelmeden kopar, kutuya siradaki ad yazilir: iki tarafin sifresi ayri (V-1)
    masa.locator(S['taraf_ekle']).click()
    odakta(masa, 'np.name')
    tut['acik'] = True
    masa.keyboard.type('Kuzey3q')
    masa.keyboard.press('Enter')
    ortak.bekle(masa, lambda: len(tut['bekleyen']) > 0, ne='tutulan yanıt')
    kopan = {ws for ws, _ in tut['bekleyen']}
    tut['acik'] = False
    tut['bekleyen'] = []
    for ws in kopan:
        ws.close()
    ortak.bekle(masa, lambda: alan(masa, 'np.name').input_value() == 'Kuzey3q', ne='sonuç bilinmiyor')
    ortak.bekle(masa, lambda: alan(masa, 'np.add').is_enabled(), 20000, ne='bağlantı geldi')
    alan(masa, 'np.name').fill('Guney3q')
    alan(masa, 'np.add').click()
    kartlar(('Kuzey3q', 'Guney3q'))


SENARYO = dict(ad='s26', baslik=('Taraf penceresi: klavye ve yavaş bağlantı', 'Party dialog: keyboard and slow connection'), kos=kos)
