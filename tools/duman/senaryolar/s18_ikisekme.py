# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman senaryosu s18: ayni profil iki sekmede,
# yeni bultende tek uyari (v19 1. gecis A-1). Ayni tarayici baglaminda savunma_bakani iki sekmede acilir (oturum
# localStorage'da, ikinci sekme girissiz acilir); iki sekmede de bir tus basilir (ses ancak kullanici etkilesiminden sonra
# acilir). Kriz Masasi iki "Herkes" bulteni yayinlar. Iki kip: Web Locks ile (guvenli baglanti) ve Web Locks gizlenmis
# (duz http'deki gibi; BroadcastChannel secimi).
# Olcut 1 (her motorda): uyariyi kazanan sekme sayisi her bultende tam 1. Kazanan, alert kilidini alan (Web Locks) ya da
# "caldim" duyuran (BroadcastChannel) sekmedir; public/js/notify-core.js createAlertClaimer.
# Olcut 2 (Web Audio olan motorda): iki sekmenin toplam ton sayisi tek uyarinin notasi kadar ve yalniz bir sekmede
# (OscillatorNode.start sayaci). Hic ton yoksa duser. Playwright'in Windows WebKit yapisinda Web Audio yoktur; orada
# ton olcumu "olculemedi" yazar.
import ortak
from ortak import SenaryoHatasi
from secici import S, sec

NOTA = 2  # notify-core.js TONE uzunlugu
SAYAC_JS = """() => { window.__dumanTon = 0; window.__dumanKazanan = 0;
  const P = window.OscillatorNode && OscillatorNode.prototype;
  if (P && !P.__duman) { const s = P.start; P.start = function (...a) { window.__dumanTon++; return s.apply(this, a); }; P.__duman = 1; }
  const M = window.LockManager && LockManager.prototype;
  if (M && M.request && !M.__duman) { const r = M.request; M.request = function (name, opts, cb) {
    return r.call(this, name, opts, (lock) => {
      if (lock && String(name).startsWith('zorby.notify.alert:')) window.__dumanKazanan++; return cb(lock); }); };
    M.__duman = 1; }
  const B = window.BroadcastChannel && BroadcastChannel.prototype;
  if (B && !B.__duman) { const pm = B.postMessage; B.postMessage = function (d) {
    if (this.name === 'zorby.notify.alert' && d && d.t === 'played') window.__dumanKazanan++; return pm.call(this, d); }; B.__duman = 1; }
}"""
OKU_JS = '() => [window.__dumanTon || 0, window.__dumanKazanan || 0]'
SES_JS = "() => typeof (window.AudioContext || window.webkitAudioContext) === 'function'"
KILITSIZ_JS = "Object.defineProperty(Navigator.prototype, 'locks', { configurable: true, get: () => undefined });"
BULTENLER = ('Duman iki sekme bülteni bir.', 'Duman iki sekme bülteni iki.')


def yayinla(masa, metin):
    masa.locator(S['bulten_metni']).fill(metin)
    masa.locator(S['bulten_gorunurluk']).select_option('public')
    masa.locator(S['bulten_gonder']).click()
    masa.locator(S['bulten_kart'], has_text=metin).first.wait_for()


def kos(o):
    _, masa, _ = o.baglam('masa')
    o.giris(masa, 'kriz_masasi')
    masa.locator(sec('sekme', ad='updates')).click()
    iki_sekme(o, masa, 'kilit', BULTENLER, False)
    iki_sekme(o, masa, 'kanal', tuple(f'{b} Kanal.' for b in BULTENLER), True)


def iki_sekme(o, masa, kip, bultenler, kilitsiz):
    ctx, t1, _ = o.baglam(f'delege-{kip}')
    if kilitsiz:
        ctx.add_init_script(KILITSIZ_JS)
    o.giris(t1, 'savunma_bakani')
    t2 = ctx.new_page()
    t2.goto(o.sunucu.adres + '/')
    ortak.uygulama_hazir(t2)
    pencere = t2.locator(S['pencere'])
    if pencere.count():
        t2.keyboard.press('Escape')
        pencere.first.wait_for(state='detached')
    sekmeler = (t1, t2)
    # sayaclar prototip uzerinde kurulur (2. gecis D-1): WebKit navigator.locks'un JS sarmalayicisini cop toplayicidan
    # sonra yeniden uretir ve ornege eklenen request ozelligi kaybolur (sekmelerden birinde sayac hic cagrilmiyordu).
    # LockManager.prototype pencere yasadikca ayni nesnedir.
    for p in sekmeler:
        p.evaluate(SAYAC_JS)
    kilit_var = t1.evaluate("() => !!(navigator.locks && navigator.locks.request)")
    if kilit_var == kilitsiz:
        raise SenaryoHatasi(f'{kip}: Web Locks durumu beklenmedik ({kilit_var})')
    ses = t1.evaluate(SES_JS)
    for p in sekmeler:
        p.bring_to_front()
        p.keyboard.press('Shift')  # kullanici etkilesimi: AudioContext acilir (notify.js unlock)
    onceki = [p.evaluate(OKU_JS) for p in sekmeler]
    for i, metin in enumerate(bultenler):
        if i:
            # ayni sekmede ust uste ton yok (TONE_GAP_MS 1500): ikinci bulten araliktan sonra
            t1.evaluate('() => new Promise((r) => setTimeout(r, 1700))')
        yayinla(masa, metin)
        for p in sekmeler:
            p.locator(S['bildirim'], has_text=metin[:20]).first.wait_for()
        ortak.bekle(t1, lambda: sum(p.evaluate(OKU_JS)[1] for p in sekmeler) - sum(x[1] for x in onceki) >= 1, ms=5000,
                    ne='bir sekme uyarıyı aldı / one tab took the alert')
        # kaybeden sekme gec kazanirsa yakalansin: secim penceresinin (300 ms) cok otesine kadar beklenir
        t1.evaluate('() => new Promise((r) => setTimeout(r, 900))')
        simdi = [p.evaluate(OKU_JS) for p in sekmeler]
        kazanan = [b[1] - a[1] for a, b in zip(onceki, simdi)]
        ton = [b[0] - a[0] for a, b in zip(onceki, simdi)]
        o.olc(f'{kip}_bulten{i + 1}_kazanan', sum(kazanan), birim='')
        if sorted(kazanan) != [0, 1]:
            raise SenaryoHatasi(ortak.iki(f'{kip}, bülten {i + 1}: uyarıyı alan sekmeler {kazanan} (beklenen tek sekme)',
                                          f'{kip}, bulletin {i + 1}: tabs that took the alert {kazanan} (expected one tab)'))
        if ses:
            o.olc(f'{kip}_bulten{i + 1}_ton', sum(ton), birim='')
            if sum(ton) != NOTA or sorted(ton) != [0, NOTA]:
                raise SenaryoHatasi(ortak.iki(f'{kip}, bülten {i + 1}: iki sekmede ton {ton} (beklenen tek sekmede {NOTA})',
                                              f'{kip}, bulletin {i + 1}: tones in two tabs {ton} (expected {NOTA} in one tab)'))
        else:
            o.olcum[f'{kip}_bulten{i + 1}_ton'] = 'ölçülemedi (Web Audio yok) / not measurable'
            o.birim[f'{kip}_bulten{i + 1}_ton'] = ''
        onceki = simdi


SENARYO = dict(ad='s18', baslik=('İki sekmede tek uyarı', 'One alert across two tabs'), kos=kos)
