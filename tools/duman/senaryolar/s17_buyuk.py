# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s17 (yalniz --basarim ya da adiyla):
# buyuk komitede harita paneli (SPEC-v18 5, K3). Demo komitesine 20 katman ve 2000 oge eklenir; Kriz Masasi 1440x900
# baglaminda panelin ilk cizimi, yakin gorunumde ilgisiz yamalarda uzun gorev, 500 ekran disi oge seciliyken ayni yamalar,
# secimin cizili oge sayisina etkisi ve klavye odaginin yamadan sonra yerinde kalmasi olculur.
# Yamalar ayri bir surecten (hazirla.mjs ilgisizYamalar) gelir: gorunumun disinda, cizili hicbir ogeye dokunmaz.
# Hedefler SPEC-v18 5'ten, olcum gurultusu icin yuzde 30 payla: uzun gorev 0 hedeflenir, senaryo yalniz buyuk gerilemede
# (ikiden fazla ya da 150 ms'den uzun uzun gorev) duser; ilk cizim 300 ms (390 ile duser); cizili artis en cok 50.
from ortak import SenaryoHatasi
import ortak

OGE = 2000

GOZLEM_JS = """
window.__dumanLt = []; window.__dumanMs = [];
try {
  new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__dumanLt.push(Math.round(e.duration)); }).observe({ type: 'longtask', buffered: true });
  new PerformanceObserver((l) => { for (const e of l.getEntries()) if (e.name === 'zm-layers-render') window.__dumanMs.push(+e.duration.toFixed(1)); }).observe({ type: 'measure', buffered: true });
} catch (e) {}
"""

HAZIR_JS = "async () => { const r = await import('/js/render.js'); return !r.cullStats().pending; }"
CIZILI_JS = "async () => (await import('/js/render.js')).cullStats().onMap"
SIFIRLA_JS = "() => { window.__dumanLt.length = 0; window.__dumanMs.length = 0; }"
OKU_JS = "() => ({ lt: window.__dumanLt.slice(), ms: window.__dumanMs.slice() })"

SEC_JS = """async () => { const s = window.zorbyStore; const m = (await import('/js/map.js')).getMap(); const b = m.getBounds().pad(1.5);
  const ids = s.raw.items.filter((i) => i.type === 'marker' && i.geometry && i.geometry.type === 'Point'
    && !b.contains([i.geometry.coordinates[1], i.geometry.coordinates[0]])).slice(0, 500).map((i) => i.id);
  const t0 = performance.now(); s.selectMany(ids); return { n: s.multi.length, ms: performance.now() - t0 }; }"""

ODAK_JS = """() => { const r = document.querySelector('#layers-host .item-row[data-key]');
  if (!r) return false; r.focus(); window.__dumanOdak = r; return document.activeElement === r; }"""


# Son yamanin tarayiciya ulastigi an (hazirla.mjs ilgisizYamalar: son oge son olarak tasinir); sabit bekleme yerine (D-5)
SON_YAMA_JS = """([id, x, y]) => { const it = window.zorbyStore.raw.items.find((i) => i.id === id);
  const c = it && it.geometry && it.geometry.coordinates; return !!c && Math.abs(c[0] - x) < 1e-9 && Math.abs(c[1] - y) < 1e-9; }"""


def yamalar_gelsin(sayfa, sonuc, nokta, adet):
    son = sonuc['ids'][-1]
    x, y = nokta[0] - 0.1 - (adet - 1) * 0.001, nokta[1]
    ortak.bekle(sayfa, lambda: sayfa.evaluate(SON_YAMA_JS, [son, x, y]), ms=5000, ne='son yama tarayıcıya ulaştı / last patch arrived')


def hazir(sayfa):
    ortak.bekle(sayfa, lambda: sayfa.evaluate(HAZIR_JS), ms=15000, ne='ekran dışı ayıklama bitti / culling done')


def yamalar(o, sayfa, katman, etiket):
    sayfa.evaluate(SIFIRLA_JS)
    r = o.hazirla('ilgisizYamalar', {'katman': katman, 'adet': 5, 'araMs': 350, 'nokta': [38.8, 34.8]})
    yamalar_gelsin(sayfa, r, [38.8, 34.8], 5)
    hazir(sayfa)
    r = sayfa.evaluate(OKU_JS)
    o.olc(f'{etiket}_panel_en_uzun', max(r['ms'] or [0]))
    # v19 1. gecis U-4: longtask yalniz Chromium'da var (Firefox ve WebKit'te supportedEntryTypes icinde yok); orada
    # sonuc 0 degil "olculemedi" yazilir ve uzun gorev olcutu uygulanmaz
    if not sayfa.evaluate("() => (PerformanceObserver.supportedEntryTypes || []).includes('longtask')"):
        o.olcum[f'{etiket}_uzun_gorev'] = 'ölçülemedi / not measurable'
        o.birim[f'{etiket}_uzun_gorev'] = ''
        return
    o.olc(f'{etiket}_uzun_gorev', len(r['lt']), birim='')
    o.olc(f'{etiket}_en_uzun', max(r['lt'] or [0]))
    if len(r['lt']) > 2 or max(r['lt'] or [0]) > 150:
        raise SenaryoHatasi(ortak.iki(f'{etiket}: ilgisiz yamada uzun görev {r["lt"]}', f'{etiket}: long tasks on unrelated patches {r["lt"]}'))


def kos(o):
    hz = o.hazirla('buyukKomite', {'oge': OGE, 'katman': 20})
    son_katman = hz['katmanlar'][-1]
    ctx, masa, _ = o.baglam('masa')
    ctx.add_init_script(GOZLEM_JS)
    o.giris(masa, 'kriz_masasi', hedef=10000)
    ortak.bekle(masa, lambda: masa.evaluate('() => window.zorbyStore.raw.items.length') >= OGE, ms=15000, ne=f'{OGE} öğe yüklendi')
    ortak.bekle(masa, lambda: masa.evaluate('() => document.querySelectorAll("#layers-host .item-row").length') > 0, ne='panel satırları')
    ilk = masa.evaluate(OKU_JS)
    o.olc('panel_ilk_cizim', max(ilk['ms'] or [0]), hedef=390)

    masa.evaluate("async () => { (await import('/js/map.js')).getMap().setView([31.3, 33.3], 11, { animate: false }); return true; }")
    hazir(masa)
    yakin = masa.evaluate(CIZILI_JS)
    o.olc('cizili_yakin', yakin, birim='')

    yamalar(o, masa, son_katman, 'secimsiz')

    sec = masa.evaluate(SEC_JS)
    if sec['n'] < 500:
        raise SenaryoHatasi(ortak.iki(f'ekran dışı seçim {sec["n"]} öğe', f'off-screen selection {sec["n"]} items'))
    o.olc('secim_500', sec['ms'])
    # secim ayiklamayi kendisi tetiklemez; kucuk bir kaydirma tam gecis yaptirir (secili ogeler korunuyorsa burada cizilir)
    # animasyonsuz panBy moveend'i ayni anda atar, tam gecis kuyrugu hemen kurulur: hazir() yeter (D-5)
    masa.evaluate("async () => { (await import('/js/map.js')).getMap().panBy([2, 0], { animate: false }); return true; }")
    hazir(masa)
    o.olc('cizili_artis', masa.evaluate(CIZILI_JS) - yakin, hedef=50, birim='')

    yamalar(o, masa, son_katman, 'secili500')

    masa.evaluate('() => { window.zorbyStore.select(null); return true; }')
    if not masa.evaluate(ODAK_JS):
        raise SenaryoHatasi(ortak.iki('panel satırı odaklanamadı', 'could not focus a panel row'))
    r = o.hazirla('ilgisizYamalar', {'katman': son_katman, 'adet': 1, 'araMs': 200, 'nokta': [38.9, 34.9]})
    yamalar_gelsin(masa, r, [38.9, 34.9], 1)
    hazir(masa)
    if not masa.evaluate('() => document.activeElement === window.__dumanOdak'):
        raise SenaryoHatasi(ortak.iki('yamadan sonra klavye odağı kayboldu', 'keyboard focus was lost after a patch'))


SENARYO = dict(ad='s17', baslik=('Büyük komite', 'Large committee'), kos=kos, basarim=True)
