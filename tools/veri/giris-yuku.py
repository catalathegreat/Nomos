# Nomos: kurgusal Model BM kriz haritasi. Zararsiz olcum betigi: bir girisin indirdigi veri (SPEC-v44 3.4).
# Kullanim: python tools/giris-yuku.py [--hesap <demo kullanicisi>] [--hiz <Mbit>] [--liste] ; gecici sunucu ve demo komitesi acar.
# Duman takimi istekleri yakaladigi icin tarayici onbellegi orada kapalidir; burada yakalama yok, dis adresler cozulmez.
import argparse
import sys
import time
from collections import defaultdict
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / 'duman'))
import ortak  # noqa: E402


def tur(yol):
    for parca, ad in (('/data/countries', 'ulke sinirlari'), ('/data/', 'oteki veri'), ('/vendor/', 'kutuphane'), ('/socket.io', 'soket'), ('/api/', 'api')):
        if parca in yol:
            return ad
    return 'stil' if yol.endswith('.css') else 'kod' if yol.endswith('.js') else 'sayfa ve resim'


def olc(ctx, adres, ad, hiz, bekle_ms=2500):
    sayfa = ctx.new_page()
    cdp = ctx.new_cdp_session(sayfa)
    cdp.send('Network.enable')
    if hiz:
        cdp.send('Network.emulateNetworkConditions', {'offline': False, 'latency': 100, 'downloadThroughput': hiz * 125000, 'uploadThroughput': hiz * 125000})
    url, kayit, hazir = {}, [], set()
    cdp.on('Network.requestWillBeSent', lambda e: url.__setitem__(e['requestId'], e['request']['url']))
    cdp.on('Network.requestServedFromCache', lambda e: hazir.add(e['requestId']))
    cdp.on('Network.loadingFinished', lambda e: kayit.append((e['requestId'], e['encodedDataLength'], time.perf_counter())))
    t0 = time.perf_counter()
    yield sayfa
    sayfa.wait_for_timeout(bekle_ms if not hiz else bekle_ms * 4)
    top, say, agdan = defaultdict(int), defaultdict(int), 0
    satir = []
    for rid, boy, t in kayit:
        u = url.get(rid, '')
        if not u.startswith(adres):
            continue
        if boy == 0 or rid in hazir:
            continue
        agdan += 1
        yol = u[len(adres):].split('?')[0]
        top[tur(yol)] += boy
        say[tur(yol)] += 1
        satir.append((boy, yol, t - t0))
    print(f'{ad}: {sum(top.values()) / 1e6:.2f} MB, {agdan} istek; ' + ', '.join(f'{k} {v / 1e3:.0f} KB/{say[k]}' for k, v in sorted(top.items(), key=lambda x: -x[1])))
    sinir = [t for _, y, t in satir if '/data/countries' in y]
    if sinir:
        print(f'  ulke sinirlari {sinir[0]:.1f} sn')
    olc.satir = satir
    sayfa.close()


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--hesap', default='karsi_komite')
    p.add_argument('--hiz', type=float, default=0)
    p.add_argument('--liste', action='store_true')
    a = p.parse_args()
    from playwright.sync_api import sync_playwright
    hesaplar = ortak.seed_hesaplari()
    with ortak.Sunucu() as srv, sync_playwright() as pw:
        kod = srv.seed()
        tar = pw.chromium.launch(args=['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'])

        def kisi(hesap, hiz, ayar):
            ctx = tar.new_context(locale='tr-TR', **ayar)
            ctx.set_default_timeout(90000)

            def ilk(s):
                ortak.giris(s, srv.adres, kod, hesap, hesaplar[hesap][0])

            def ikinci(s):
                s.goto(srv.adres + '/')
                ortak.uygulama_hazir(s)

            for ad, ac in (('ilk', ilk), ('ikinci', ikinci)):
                g = olc(ctx, srv.adres, f'{hesap}, {ad} giris', hiz)
                s = next(g)
                t0 = time.perf_counter()
                ac(s)
                print(f'  harita cizildi {time.perf_counter() - t0:.1f} sn')
                next(g, None)
                if a.liste and ad == 'ilk':
                    for boy, yol, t in sorted(olc.satir, reverse=True):
                        print(f'  {boy:8d} {t:5.1f} {yol}')
            ctx.close()

        # once masa girer (gercekte de oyle): br halleri arka planda hazirlanir
        kisi('kriz_masasi', 0, {'viewport': {'width': 1366, 'height': 900}})
        time.sleep(8)
        kisi(a.hesap, a.hiz, {'viewport': {'width': 375, 'height': 812}, 'is_mobile': True, 'has_touch': True})
        tar.close()


if __name__ == '__main__':
    main()
