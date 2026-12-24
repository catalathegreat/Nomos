# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s19: telefonda giris formu ve
# Kriz Masasi (v19 1. gecis U-1, U-2). 390x844 dokunmatik baglam.
#  - U-2: dokunmatik ekranda (pointer: coarse) giris formundaki gorunur yazi alanlari en az 16 px (iOS 16 px altindaki
#    alana odaklaninca sayfayi yakinlastirir). Motor dokunmatigi bildirmiyorsa olcum "olculemedi" yazar.
#  - U-1: uzun adli komitede Kriz Masasi telefonda; ad en az 110 px genis kalir: sigmazsa ikinci satira iner
#    (html[data-name-line]). v36 ust cubugu sadelesince (oturum kodu Davet penceresinde) ad cogu zaman ilk satira sigar;
#    iki karar da kurala uyar, olcut karar verildikten sonra degismemesidir. Ayri bir surec 12 islem
#    yapar (her biri Kriz Masasina yama ve #session-info degisimi getirir). Olcut: kok ozniteligi bu sirada HIC
#    degismez (her degisim butun belgenin stilini gecersizler, zorunlu yerlesim). Chromium'da uzun gorev de sayilir.
import ortak
from ortak import SenaryoHatasi
from secici import S

UZUN_AD = 'Duman Telefon Komitesi Uzun Adlı Kriz Oturumu'
ALAN_JS = """() => [...document.querySelectorAll('input, select, textarea')]
  .filter((e) => !['checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'button', 'submit'].includes(e.type))
  .filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden')
  .map((e) => ({ ad: e.name || e.id || e.className || e.tagName, px: parseFloat(getComputedStyle(e).fontSize) }))"""
# ad kurali (sessionclock.js TOPBAR_NAME_MIN_PHONE_PX): ikinci satirdaysa ya da ilk satirda en az 110 px ise dogru; ad yoksa null
AD_JS = """() => { const n = document.querySelector('#session-info .session-name'); if (!n) return null;
  return document.documentElement.getAttribute('data-name-line') === '1' || n.getBoundingClientRect().width >= 110; }"""
KOK_JS = """() => { window.__dumanKok = 0; window.__dumanLt = [];
  new MutationObserver((l) => { window.__dumanKok += l.length; }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-name-line'] });
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__dumanLt.push(Math.round(e.duration)); }).observe({ type: 'longtask' }); } catch (e) {}
  return document.documentElement.getAttribute('data-name-line'); }"""


def kos(o):
    ctx, tel, _ = o.baglam('telefon-masa', kip='telefon')
    tel.goto(o.sunucu.adres + '/')
    tel.locator(S['katil_form']).wait_for()
    if tel.evaluate("() => matchMedia('(pointer: coarse)').matches"):
        alanlar = tel.evaluate(ALAN_JS)
        kucuk = [a for a in alanlar if a['px'] < 16]
        o.olc('giris_alani', len(alanlar), birim='')
        o.olc('giris_en_kucuk_yazi', min([a['px'] for a in alanlar] or [0]), birim='px')
        if not alanlar or kucuk:
            raise SenaryoHatasi(ortak.iki(f'dokunmatik ekranda 16 px altı yazı alanı: {kucuk}', f'text fields under 16 px on touch: {kucuk}'))
    else:
        o.olcum['giris_en_kucuk_yazi'] = 'ölçülemedi (pointer: coarse yok) / not measurable'
        o.birim['giris_en_kucuk_yazi'] = ''

    hz = o.hazirla('islemler', {'islemler': [
        {'kind': 'session:update', 'patch': {'name': UZUN_AD}},
        {'kind': 'layer:create', 'layer': {'name': 'Duman telefon katmanı', 'visibility': {'mode': 'admin'}}},
    ]})
    katman = hz[1]['layer']['id']
    o.giris(tel, 'kriz_masasi')
    ortak.bekle(tel, lambda: tel.evaluate(AD_JS) is True, ms=5000,
                ne='ad ya ikinci satırda ya da ilk satırda en az 110 px / the name is on the second line or at least 110 px wide')
    ilk_karar = tel.evaluate("() => document.documentElement.getAttribute('data-name-line')")

    tel.evaluate(KOK_JS)
    islemler = [{'kind': 'item:create', 'item': {'type': 'marker', 'layerId': katman, 'title': f'Telefon {i + 1}',
                 'geometry': {'type': 'Point', 'coordinates': [38.8, 34.8 + i * 0.01]}, 'icon': {'shape': 'circle', 'color': '#2563eb'}}}
                for i in range(12)]
    son = o.hazirla('islemler', {'islemler': islemler})[-1]
    son_id = son['item']['id'] if 'item' in son else son['id']
    ortak.bekle(tel, lambda: tel.evaluate('(id) => window.zorbyStore.raw.items.some((i) => i.id === id)', son_id), ms=8000,
                ne='son yama geldi / last patch arrived')
    tel.evaluate('() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 300))))')
    kok = tel.evaluate('() => window.__dumanKok')
    lt = tel.evaluate('() => window.__dumanLt')
    o.olc('kok_oznitelik_degisimi', kok, birim='')
    if tel.evaluate("() => (PerformanceObserver.supportedEntryTypes || []).includes('longtask')"):
        o.olc('uzun_gorev', len(lt), birim='')
    else:
        o.olcum['uzun_gorev'] = 'ölçülemedi (longtask yok) / not measurable'
        o.birim['uzun_gorev'] = ''
    if kok:
        raise SenaryoHatasi(ortak.iki(f'12 yamada kök özniteliği {kok} kez değişti (beklenen 0)',
                                      f'the root attribute changed {kok} times over 12 patches (expected 0)'))
    if tel.evaluate("() => document.documentElement.getAttribute('data-name-line')") != ilk_karar:
        raise SenaryoHatasi('adın satır kararı değişti / the name line decision changed')
    if tel.evaluate(AD_JS) is not True:
        raise SenaryoHatasi('ad ilk satırda 110 px altına indi / the name shrank below 110 px on the first line')


SENARYO = dict(ad='s19', baslik=('Telefonda Kriz Masası', 'Crisis Staff on a phone'), kos=kos)
