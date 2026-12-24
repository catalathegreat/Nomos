# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s25: eski komitede taraflar
# (docs/tasarim-v24/taraf-tasarim.md 5, 7, 8, 10, 11; akis.md 4.7). Demo komitesi eski bicimdedir: giris ve ordular ayri.
#  - acilista hicbir sey yazilmaz; sekme basindaki oneriden Eslestir acilir, iki giris iki orduya tek islemle baglanir
#  - toplu ekleme onizlemesi: iki hazir ve bir hatali satir; dugme "2 tarafi ekle", hatali satir kutuda kalir; "Hepsi
#    birbirine: Dusman" tek islemle yazilir
#  - "Birlik koy": ikon tarafin renginde, o tarafin ordusunda ve yalniz o tarafin girisine acik dogar
#  - delege gorunumu: kendi birligini gorur; oteki delegenin cercevelerinde, DOM'unda ve deposunda birligin adi yok;
#    hicbir delegeye ordu adi gitmez (lejant acilana kadar)
#  - "Kimler gorebilir" listesinde oteki tarafin tek satiri isaretlenince birlik o delegeye gelir
#  - Savas: cift kartindaki yazili dugmeyle iliski degisir; lejant (SPEC-v38): yalniz taraflar, baslik yok
# 375 px: Taraflar sekmesi ve Savas iliskileri yana tasmaz.
import denetim
import ortak
from ortak import SenaryoHatasi
from secici import S, ad, sec

DURUM_JS = """() => { const r = window.zorbyStore.raw; return {
  rev: r.session.rev ?? null,
  factions: r.factions.map((f) => ({ id: f.id, name: f.name, color: f.color, profiles: (f.parties && f.parties.profiles) || [] })),
  profiles: r.profiles.map((p) => ({ id: p.id, username: p.username })), relations: r.relations || {} }; }"""
OGE_JS = """(b) => { const it = window.zorbyStore.raw.items.find((i) => i.title === b);
  return it ? { id: it.id, factionId: it.factionId, color: it.icon.color, vis: it.visibility } : null; }"""
TASMA_JS = "() => [document.documentElement.scrollWidth, window.innerWidth]"
BIRLIK = 'Piyade'  # delegenin okudugu ad; masada ordunun adi ve numarayla dogar (SPEC-v44 1.7)
MASADA = 'İsrail Ordusu Piyade 1'
ORDULAR = ('İsrail Ordusu', 'Lübnan Ordusu', 'Batı Emirliği', 'Ada Cumhuriyeti')


def yok_mu(kayit, sayfa, adlar, ne):
    r = denetim.gizli_tara(kayit, sayfa, adlar)
    if not denetim.gizli_yok_mu(r):
        raise SenaryoHatasi(f'{ne}: {r}')


def bildirimleri_kapat(p):
    for x in p.locator(S['bildirim_kapat']).all():
        try:
            x.click(timeout=1000)
        except Exception:  # noqa: BLE001 bildirim kendiliginden kapandi
            pass


def kos(o):
    _, masa, _ = o.baglam('masa', boyut=(1440, 900))
    o.giris(masa, 'kriz_masasi')
    _, d1, k1 = o.baglam('savunma')
    o.giris(d1, 'savunma_bakani')
    _, d2, k2 = o.baglam('karsi')
    o.giris(d2, 'karsi_komite')

    masa.locator(sec('sekme', ad='profiles')).click()
    ilk = masa.evaluate(DURUM_JS)
    if any(f['profiles'] for f in ilk['factions']):
        raise SenaryoHatasi(f'açılışta bağ kuruldu / linked on opening: {ilk["factions"]}')
    giris = {p['username']: p['id'] for p in ilk['profiles']}
    israil, lubnan = [f['id'] for f in ilk['factions']]

    # Eslestir
    masa.locator(S['taraf_eslestir']).click()
    p = masa.locator(S['taraf_penceresi'])
    p.locator(sec('eslestir_secim', ordu=israil)).select_option(giris['savunma_bakani'])
    p.locator(sec('eslestir_secim', ordu=lubnan)).select_option(giris['karsi_komite'])
    p.locator(S['pencere_birincil']).click()
    p.wait_for(state='detached')
    ortak.bekle(masa, lambda: [f['profiles'] for f in masa.evaluate(DURUM_JS)['factions']] == [[giris['savunma_bakani']], [giris['karsi_komite']]], ne='iki bağ kuruldu / two links')

    # Toplu ekleme
    masa.locator(S['taraf_diger']).first.click()
    masa.locator(S['menu']).get_by_role('menuitem', name=ad('toplu_taraf')).click()
    p = masa.locator(S['taraf_penceresi'])
    p.locator('textarea').fill('Batı Emirliği\nAda Cumhuriyeti\nkarsi_komite:gizli1:Çakışan Masa')
    dugme = p.locator(S['pencere_birincil'])
    if dugme.inner_text().strip() != ad('n_taraf_ekle', n=2):
        raise SenaryoHatasi(f'düğme sayısı / button count: {dugme.inner_text()!r}')
    p.locator(S['toplu_iliski']).select_option('hostile')
    dugme.click()
    ortak.bekle(masa, lambda: p.locator('textarea').input_value().strip().startswith('karsi_komite'), ne='hatalı satır kutuda / bad line stays')
    bildirimleri_kapat(masa)
    p.locator(S['pencere_ilk']).click()
    masa.locator(S['pencere']).get_by_role('button', name=ad('kapat'), exact=True).last.click()
    masa.locator(S['pencere']).wait_for(state='detached')
    st = masa.evaluate(DURUM_JS)
    yeni = [f for f in st['factions'] if f['id'] not in (israil, lubnan)]
    cift = '|'.join(sorted(f['id'] for f in yeni))
    if len(yeni) != 2 or not all(len(f['profiles']) == 1 for f in yeni) or st['relations'].get(cift) != 'hostile':
        raise SenaryoHatasi(f'toplu ekleme / bulk add: {yeni} {st["relations"]}')

    # Birlik koy
    masa.locator(sec('taraf_ac', kart=israil, giris=giris['savunma_bakani'])).first.click()
    masa.locator(sec('birlik_koy', ordu=israil)).click()
    masa.locator(S['birlik_cipi']).wait_for()
    bildirimleri_kapat(masa)
    masa.locator(S['harita']).click(position={'x': 300, 'y': 500})
    # SPEC-v37 2.2: "Birlik koy" ile acilan secicide o taraf secili gelir
    masa.locator(S['secici_taraf']).wait_for()
    if masa.locator(sec('taraf_cipi', ordu=israil)).get_attribute('aria-checked') != 'true':
        raise SenaryoHatasi('Birlik koy: taraf seçili gelmedi / Place unit: the party was not preselected')
    masa.locator(S['ikon_secenek']).first.click()
    masa.locator(S['pencere']).locator(S['pencere_birincil']).click()
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, MASADA), ne='birlik kondu / unit placed')
    it = masa.evaluate(OGE_JS, MASADA)
    renk = [f['color'] for f in st['factions'] if f['id'] == israil][0]
    if it['factionId'] != israil or it['color'] != renk or it['vis']['mode'] != 'custom' or it['vis']['allowedProfiles'] != [giris['savunma_bakani']] or it['vis']['allowedGroups']:
        raise SenaryoHatasi(f'birlik / unit: {it}')
    # v25 kapanis: cip birlik geldikten hemen sonraki cizimde kalkar; yuklu makinede WebKit'te bir an sonra (tek basina 4/4)
    ortak.bekle(masa, lambda: masa.locator(S['birlik_cipi']).count() == 0, ms=2000,
                ne='araç bırakılınca çip kalkar / the chip goes when the tool is released')

    # Delege gorunumu
    satir = S['oge_satiri'] + f'[title*="{BIRLIK}"]'
    ortak.bekle(d1, lambda: d1.locator(satir).count() > 0, ne='birlik kendi delegesinde / unit at its own delegate')
    yok_mu(k2, d2, (BIRLIK, it['id']), 'birlik öteki delegede / unit at the other delegate')
    yok_mu(k1, d1, ORDULAR, 'ordu adı delegede / army name at a delegate')
    yok_mu(k2, d2, ORDULAR, 'ordu adı delegede / army name at a delegate')

    # Kimler gorebilir: oteki tarafin tek satiri
    kutu = masa.locator(sec('gorunurluk_taraf', kart=lubnan))
    kutu.scroll_into_view_if_needed()
    if kutu.is_checked() or not masa.locator(sec('gorunurluk_taraf', kart=israil)).is_checked():
        raise SenaryoHatasi('görünürlük satırları / visibility rows')
    kutu.check()
    ortak.bekle(d2, lambda: d2.locator(satir).count() > 0, ne='birlik öteki delegeye açıldı / unit opened to the other delegate')

    # Savas: iliski dugmesi
    masa.locator(sec('sekme', ad='war')).click()
    masa.locator(sec('iliski', a=israil, b=lubnan, r='ceasefire')).click()
    anahtar = '|'.join(sorted((israil, lubnan)))
    ortak.bekle(masa, lambda: masa.evaluate(DURUM_JS)['relations'].get(anahtar) == 'ceasefire', ne='ilişki değişti / relation changed')

    # Lejant (SPEC-v38): yalniz taraflar, baslik yok; masada ve delegede taraf adi (bilerek acildi)
    o.hazirla('islemler', {'islemler': [{'kind': 'party:legend', 'factionId': israil, 'on': True}]})
    ortak.bekle(masa, lambda: 'İsrail Ordusu' in (masa.locator(S['lejant']).text_content() or ''), ne='taraf masanın lejantında / party in the desk legend')
    if masa.locator(S['lejant_baslik']).count():
        raise SenaryoHatasi('masada lejant başlığı / legend heading at the desk')
    ortak.bekle(d2, lambda: 'İsrail Ordusu' in d2.locator(S['lejant']).inner_text(), ne='taraf delegenin lejantında / party in the delegate legend')
    if d2.locator(S['lejant_baslik']).count():
        raise SenaryoHatasi('delegede lejant başlığı / legend heading at a delegate')
    yok_mu(k2, d2, ORDULAR[1:], 'öteki ordu adı delegede / another army name at a delegate')

    # 375 px
    # daraltma boy degisiminden az sonra olur (WebKit); kapanmadan bakilirsa panel acilmadan sekme aranir
    masa.set_viewport_size({'width': 375, 'height': 812})
    ortak.bekle(masa, lambda: masa.evaluate("document.body.classList.contains('left-collapsed')"), ne='sol panel daraldı / left panel collapsed')
    for t in ('war', 'profiles'):
        if masa.evaluate("document.body.classList.contains('left-collapsed')"):
            masa.locator(S['sol_panel_dugmesi']).click()
        masa.locator(sec('sekme', ad=t)).click()
        w = masa.evaluate(TASMA_JS)
        if w[0] > w[1] + 1:
            raise SenaryoHatasi(f'{t} 375 px yatay taşıyor / overflows: {w}')


SENARYO = dict(ad='s25', baslik=('Eski komitede taraflar', 'Parties in an older committee'), kos=kos)
