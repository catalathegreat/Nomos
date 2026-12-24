# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s34: ikonlarin ulkeye etkisi (SPEC-v36).
# Uc sekme: masa, Botsvana delegasyonu, rakip delege. Olcut:
#  - masa taninan glifli ikonu tek tikla tesis yapar; tur, ulke ve hazir etki (Genel istikrar +1) gelir; etkin istikrar Orta -> Yuksek
#  - durum yongasiyla Hasarli: etkin istikrar Orta'ya duser ve bildirim "Yuksek -> Orta" der; Imha da Orta; Aktif yine Yuksek
#  - ikon silinince Orta, Ctrl+Z ile ikon ve Yuksek geri gelir (etki karta yazilmaz, tabani hep Orta)
#  - Etki gozu acilir ve kapanir
#  - delegasyon etkin degeri ve dokumu gorur; rakip yalniz etkin degeri gorur (taban, dokum ve ikonun etkileri gitmez)
#  - 390 px'te rakip delegenin ulke paneli yatay tasmaz
import denetim
import ortak
from ortak import SenaryoHatasi

SIFRE = 'Duman-34-Deneme'
ULKE = 'BWA'
ALAN = '[data-field="{}"]'
GOV_JS = "(id) => { const g = window.zorbyStore.raw.govs && window.zorbyStore.raw.govs[id]; return g ? JSON.parse(JSON.stringify(g)) : null; }"
ETKIN_JS = """(id) => import('/js/gov-model.js').then((M) => { const s = window.zorbyStore.raw; const g = s.govs && s.govs[id];
  return g ? M.effectiveCard(g, s, id).card.welfare.stability : null; })"""
OGE_JS = "(id) => { const it = window.zorbyStore.raw.items.find((i) => i.id === id); return it ? JSON.parse(JSON.stringify(it)) : null; }"
SEC_ULKE = "(id) => window.zorbyStore.select({ kind: 'country', id })"
SEC_OGE = "(id) => window.zorbyStore.select({ kind: 'item', id })"
BILDIRIM_JS = "() => [...document.querySelectorAll('#toast-root .toast')].map((n) => n.textContent).join(' | ')"


def kur(o):
    t1, t2, kat = o.hazirla('islemler', {'islemler': [
        {'kind': 'party:create', 'name': 'Botsvana Heyeti 34', 'color': '#2563eb', 'account': {'username': 'botsvana34', 'password': SIFRE}, 'faction': {}},
        {'kind': 'party:create', 'name': 'Rakip Heyet 34', 'color': '#7c2d12', 'account': {'username': 'rakip34', 'password': SIFRE}, 'faction': {}},
        {'kind': 'layer:create', 'layer': {'name': 'Etki 34', 'visibility': {'mode': 'public'}}},
    ]})
    bp = t1['profile']['id']
    sonuc = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'settings': {'gameDate': '1975-01-01'}}},
        {'kind': 'gov:update', 'id': ULKE, 'patch': {'welfare': {'stability': 'moderate'},
                                                       'delegation': {'profiles': [bp], 'groups': []}}},
        {'kind': 'item:create', 'item': {'type': 'marker', 'layerId': kat['layer']['id'], 'title': 'Gaborone Kurumu 34',
                                         'icon': {'key': 'zm:government'}, 'geometry': {'type': 'Point', 'coordinates': [25.9, -24.65]},
                                         'visibility': {'mode': 'public'}}},
    ]})
    return sonuc[2]['item']['id']


def etkin(sayfa):
    return sayfa.evaluate(ETKIN_JS, ULKE)


def kos(o):
    o.ek_sifreler.append(SIFRE)
    kurum = kur(o)
    _, masa, _ = o.baglam('masa', boyut=(1440, 900))
    o.giris(masa, 'kriz_masasi')
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, kurum) is not None, ne='kurum ikonu masada / institution icon at the desk')

    # 1. tek tik oneri: tur, ulke ve hazir etki (kullanici ikona haritada Botsvana'ya bakarken tiklar; ulke verisi gorunur alana gore yuklenir)
    masa.evaluate("([lat, lng, z]) => import('/js/map.js').then((m) => { m.getMap().setView([lat, lng], z, { animate: false }); })", [-22.3, 24.7, 6])
    ortak.bekle(masa, lambda: masa.evaluate("(p) => import('/js/countries.js').then((c) => c.countryAt({ lat: p[1], lng: p[0] }))", [25.9, -24.65]) == ULKE,
                ne='Botsvana ülke verisi yüklendi / Botswana country data loaded')
    masa.evaluate(SEC_OGE, kurum)
    masa.locator('#inspector ' + ALAN.format('economy.create')).click()
    ortak.bekle(masa, lambda: ((masa.evaluate(OGE_JS, kurum) or {}).get('economy') or {}).get('kind') == 'institution', ne='tesis oldu / became a facility')
    eko = masa.evaluate(OGE_JS, kurum)['economy']
    if eko.get('owner') != ULKE or {'section': 'welfare', 'key': 'stability', 'amount': 1} not in (eko.get('effects') or []):
        raise SenaryoHatasi(f'öneri ülke ya da hazır etki koymadı / suggestion missed owner or preset effect: {eko}')
    ortak.bekle(masa, lambda: etkin(masa) == 'high', ne='etkin istikrar Yüksek / effective stability high')
    if (masa.evaluate(GOV_JS, ULKE) or {}).get('welfare', {}).get('stability') != 'moderate':
        raise SenaryoHatasi('etki karta yazıldı / the effect was written into the sheet')
    if not masa.locator('.leaflet-marker-icon .zm-eco-badge').count():
        raise SenaryoHatasi('masada etki rozeti yok / no effect badge at the desk')

    # 2. Hasarli: istikrar duser, bildirim; Imha; Aktif. eco-notify.js ayni 250 ms icindeki degisiklikleri tek bildirimde toplar
    # (BURST_MS); tesis yapimi ile hasar o pencereye dusmesin diye tesisin paneli kurulduktan (degisiklik olayi geldikten) sonra
    # pencerenin kapanmasi beklenir.
    masa.locator('#inspector .eco-now').wait_for()
    ortak.bekle(masa, lambda: not masa.evaluate("() => import('/js/eco-notify.js').then((m) => m.ecoNotifyBusy())"), ne='bildirim penceresi kapandı / notice window closed')
    masa.locator('#inspector .insp-status[data-status="damaged"]').click()
    ortak.bekle(masa, lambda: etkin(masa) == 'moderate', ne='hasarlıda istikrar Orta / damaged: moderate')
    ortak.bekle(masa, lambda: 'Gaborone Kurumu 34' in masa.evaluate(BILDIRIM_JS), ne='etki bildirimi / effect notice')
    metin = masa.evaluate(BILDIRIM_JS)
    if 'Yüksek' not in metin or 'Orta' not in metin:
        raise SenaryoHatasi(f'bildirim değişimi söylemiyor / notice does not state the change: {metin}')
    masa.locator('#inspector .insp-status[data-status="destroyed"]').click()
    ortak.bekle(masa, lambda: (masa.evaluate(OGE_JS, kurum) or {}).get('status') == 'destroyed', ne='imha / destroyed')
    if etkin(masa) != 'moderate':
        raise SenaryoHatasi('imhada etki kalktı değil / destroyed icon still affects the sheet')
    masa.locator('#inspector .insp-status[data-status="active"]').click()
    ortak.bekle(masa, lambda: etkin(masa) == 'high', ne='aktifte yine Yüksek / active again: high')

    # 3. silme ve Ctrl+Z
    # arayuzun kendi islem yolu (ayni soket, geri al gecmisine yazilir); hazirlama tarifi gecmise yazmaz
    masa.evaluate("(id) => import('/js/api.js').then((a) => a.op('item:delete', { id }))", kurum)
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, kurum) is None and etkin(masa) == 'moderate', ne='silinince Orta / deleted: moderate')
    masa.keyboard.press('Escape')
    masa.locator('#map').focus()
    masa.keyboard.press('Control+z')
    ortak.bekle(masa, lambda: masa.evaluate(OGE_JS, kurum) is not None and etkin(masa) == 'high', ne='Ctrl+Z ikonu ve etkiyi geri getirdi / undo restored icon and effect')

    # 4. Etki gozu
    dugme = masa.locator('.eco-lens-btn')
    dugme.wait_for()
    dugme.click()
    ortak.bekle(masa, lambda: masa.evaluate("() => !!document.querySelector('.zm-eco-lens')"), ne='Etki gözü açık / lens on')
    masa.locator('.eco-lens-strip').wait_for()
    dugme.click()
    ortak.bekle(masa, lambda: masa.evaluate("() => !document.querySelector('.zm-eco-lens')"), ne='Etki gözü kapandı / lens off')

    # 5. delegasyon ve rakip
    _, dost, _ = o.baglam('dost', kip='delege')
    o.giris_ham(dost, 'botsvana34', SIFRE)
    _, rakip, _ = o.baglam('rakip', kip='delege')
    o.giris_ham(rakip, 'rakip34', SIFRE)
    ortak.bekle(dost, lambda: ((dost.evaluate(GOV_JS, ULKE) or {}).get('welfare') or {}).get('stability') == 'high', ne='delegasyon etkin değeri görür / delegation sees effective value')
    if not (dost.evaluate(GOV_JS, ULKE) or {}).get('eff'):
        raise SenaryoHatasi('delegasyona döküm gitmedi / no breakdown for the delegation')
    ortak.bekle(rakip, lambda: ((rakip.evaluate(GOV_JS, ULKE) or {}).get('welfare') or {}).get('stability') == 'high', ne='rakip etkin değeri görür / rival sees effective value')
    rk = rakip.evaluate(GOV_JS, ULKE)
    if 'eff' in rk or 'moderate' in str(rk):
        raise SenaryoHatasi(f'rakibe taban ya da döküm gitti / base or breakdown reached the rival: {rk}')
    ro = rakip.evaluate(OGE_JS, kurum) or {}
    if 'effects' in str(ro):
        raise SenaryoHatasi('rakibe ikonun etkileri gitti / icon effects reached the rival')
    if rakip.locator('.leaflet-marker-icon .zm-eco-badge').count():
        raise SenaryoHatasi('rakip etki rozeti görüyor / rival sees an effect badge')

    # 6. 375 px rakip ulke paneli (SPEC-v37 3.6)
    rakip.set_viewport_size({'width': 375, 'height': 812})
    rakip.evaluate(SEC_ULKE, ULKE)
    rakip.locator('#inspector ' + ALAN.format('gov.open')).wait_for()
    if 'taban' in rakip.locator('#inspector').inner_text():
        raise SenaryoHatasi('rakip panelinde taban yazıyor / the rival panel shows the base')
    if denetim.yatay_tasma(rakip) > 0:
        raise SenaryoHatasi('375 px ülke paneli yatay taşıyor / the country panel overflows at 375 px')


SENARYO = dict(ad='s34', baslik=('İkonların ülkeye etkisi', 'Effects of icons on countries'), kos=kos)
