# Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin Python birim testleri.
# Tarayici ve sunucu gerektirmez (saf islevler). npm run duman -- --birim; her kosunun basinda da calisir.
import json
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

BURASI = Path(__file__).resolve().parent
sys.path.insert(0, str(BURASI))

import denetim  # noqa: E402
import kos  # noqa: E402
import ortak  # noqa: E402

DEPO = ortak.DEPO


class Hesaplar(unittest.TestCase):
    def test_seed_basligindaki_bes_hesap(self):
        h = ortak.seed_hesaplari()
        self.assertEqual(sorted(h), ['gozlemci', 'istihbarat_sefi', 'karsi_komite', 'kriz_masasi', 'savunma_bakani'])
        self.assertIn('admin', h['kriz_masasi'][1])

    def test_bos_bozuk_ve_bosluklu(self):
        self.assertEqual(ortak.hesaplari_oku(''), {})
        self.assertEqual(ortak.hesaplari_oku(None), {})
        self.assertEqual(ortak.hesaplari_oku('//   kullanici sifre (rol)\n// a / b\n'), {})
        self.assertEqual(ortak.hesaplari_oku('//     ali / s1     (Kabine A)   '), {'ali': ('s1', 'Kabine A')})

    def test_maskele(self):
        self.assertEqual(ortak.maskele('a gizli1 b gizli12', ['gizli1', 'gizli12', '']), 'a *** b ***')


class YolBekcisi(unittest.TestCase):
    ORTAM = {'LOCALAPPDATA': r'C:\Users\x\AppData\Local', 'USERPROFILE': r'C:\Users\x', 'HOME': '/home/x'}

    def ok(self, yol, platform='win32'):
        return ortak.yol_guvenli_mi(yol, depo=r'C:\wt\depo', ortam=self.ORTAM, platform=platform, disk=False)[0]

    def test_windows_metin_kurallari(self):
        self.assertTrue(self.ok(r'C:\Users\x\AppData\Local\Temp\zorby-duman-ab12'), 'Temp altindaki onekli klasor izinli')
        self.assertFalse(self.ok(r'C:\Users\x\AppData\Local\ZorbyMap\data'), 'kullanicinin veri klasoru')
        self.assertFalse(self.ok(r'C:\Users\x\AppData\Local\ZorbyMap\zorby-duman-x'), 'ZorbyMap altinda onekli ad da yasak')
        self.assertFalse(self.ok(r'c:/users/X/appdata/local/zorbymap/zorby-duman-x'), 'buyuk/kucuk harf ve ayirac farki')
        self.assertFalse(self.ok(r'C:\wt\depo\zorby-duman-x'), 'depo ici')
        self.assertFalse(self.ok(r'C:\WT\DEPO\tmp\zorby-duman-x'), 'depo ici, buyuk harf')
        self.assertFalse(self.ok(r'C:\Users\x\AppData\Local\Temp\baska'), 'onek yok')
        self.assertFalse(self.ok(r'C:\Users\x\AppData\Local\Temp\zorby-duman-x\..\..\ZorbyMap'), '.. ile kacis')
        self.assertFalse(self.ok('zorby-duman-x'), 'goreli yol')
        self.assertFalse(self.ok(''), 'bos')

    def test_posix_metin_kurallari(self):
        self.assertTrue(self.ok('/tmp/zorby-duman-ab', platform='linux'))
        self.assertFalse(self.ok('/home/x/.local/share/zorby-map/zorby-duman-a', platform='linux'))

    def test_disk_bos_olmayan_ve_bos_klasor(self):
        d = ortak.gecici_klasor()
        try:
            self.assertTrue(ortak.yol_guvenli_mi(d)[0], 'yeni gecici klasor')
            Path(d, 'x').write_text('1')
            self.assertFalse(ortak.yol_guvenli_mi(d)[0], 'bos olmayan klasor')
        finally:
            shutil.rmtree(d, ignore_errors=True)
        self.assertFalse(ortak.yol_guvenli_mi(d)[0], 'olmayan klasor')

    def test_temiz_ortam_ve_adres(self):
        t = ortak.temiz_ortam({'ZORBY_DATA_DIR': 'x', 'zorby_event_limit_scale': '0', 'PORT': '4000', 'HOST': 'a', 'PATH': 'p'})
        self.assertEqual(t, {'PATH': 'p'})
        self.assertTrue(ortak.adres_guvenli_mi('http://127.0.0.1:5000', 5000))
        self.assertFalse(ortak.adres_guvenli_mi('http://127.0.0.1:5000', 5001), 'bildirilen port degil')
        self.assertFalse(ortak.adres_guvenli_mi('http://localhost:5000', 5000))
        for p in (3077, 3215, 3216, 3217):
            self.assertFalse(ortak.adres_guvenli_mi(f'http://127.0.0.1:{p}', p))
            with self.assertRaises(ortak.GuvenlikHatasi):
                ortak.adres_kur(p)


class ArtikKlasor(unittest.TestCase):
    def setUp(self):
        self.kok = tempfile.mkdtemp(prefix='duman-test-kok-')

    def tearDown(self):
        shutil.rmtree(self.kok, ignore_errors=True)

    def klasor(self, ad, pid=None):
        p = Path(self.kok, ad)
        p.mkdir()
        if pid is not None:
            (p / '.lock').write_text(json.dumps({'pid': pid}))
        return p

    def test_yalniz_kilitli_ve_sahipsiz_duman_klasoru(self):
        olu = self.klasor('zorby-duman-olu', pid=111)
        canli = self.klasor('zorby-duman-canli', pid=222)
        kilitsiz = self.klasor('zorby-duman-kilitsiz')
        kanit = self.klasor('zorby-kanit-x', pid=111)
        baska = self.klasor('baska', pid=111)
        silinen = ortak.artiklari_temizle(self.kok, yasiyor=lambda pid: pid == 222)
        self.assertEqual(silinen, ['zorby-duman-olu'])
        self.assertFalse(olu.exists())
        for p in (canli, kilitsiz, kanit, baska):
            self.assertTrue(p.exists(), p.name)

    def test_node_bekcisinin_reddi_guvenlik_hatasi(self):
        """D-3: sunucu.mjs veri klasorunu reddedip 4 ile cikarsa Sunucu GuvenlikHatasi verir (kurulum hatasi degil).
        Python bekcisi atlanir, Node bekcisine bos olmayan bir zorby-duman- klasoru verilir (gercek node sureci)."""
        dolu = Path(tempfile.mkdtemp(prefix=ortak.ONEK))
        (dolu / 'baska-dosya.txt').write_text('x')
        eski_kl, eski_yol = ortak.gecici_klasor, ortak.yol_guvenli_mi
        ortak.gecici_klasor = lambda: str(dolu)
        ortak.yol_guvenli_mi = lambda *a, **k: (True, '')
        try:
            with self.assertRaises(ortak.GuvenlikHatasi):
                with ortak.Sunucu():
                    pass
        finally:
            ortak.gecici_klasor, ortak.yol_guvenli_mi = eski_kl, eski_yol
            shutil.rmtree(dolu, ignore_errors=True)

    def test_surec_yasiyor_mu_kendi_surecimiz(self):
        self.assertTrue(ortak.surec_yasiyor_mu(os.getpid()))
        self.assertFalse(ortak.surec_yasiyor_mu(0))
        self.assertFalse(ortak.surec_yasiyor_mu(-5))


class Kalip(unittest.TestCase):
    def test_js_kalibiyla_ayni_metin(self):
        src = (DEPO / 'test' / 'v17-adlandirma.test.js').read_text(encoding='utf-8')
        tr = re.search(r'^const TR_TUR = /(.*)/u;$', src, re.M).group(1)
        en = re.search(r'^const EN_ROUND = /(.*)/;$', src, re.M).group(1)
        self.assertEqual(denetim.TR_TUR_KAYNAK, tr)
        self.assertEqual(denetim.EN_ROUND_KAYNAK, en)

    def test_v17_ornek_kumesi(self):
        for w in ['tur', 'Tur', 'turu', 'turun', 'tura', 'turda', 'turdan', 'turdaki', 'turla', 'turuyla', 'turunun', 'turuna',
                  'turunda', 'turundan', 'turunu', 'turlar', 'turları', 'turların', 'turlara', 'turlarda', 'turlardan', 'turlarına',
                  'turlarıyla', 'Bu turda kayıp yok.', '"Tur 3 sonu"', 'kriz turuna dön']:
            self.assertRegex(w, denetim.TR_TUR, w)
        for w in ['tür', 'türü', 'türler', 'turuncu', 'kültür', 'oluştur', 'Oturumu oluştur', 'turist', 'turnuva',
                  'altyapı türünde', 'doldurun', 'durur', 'Katmanı kaldırın', 'unsur', 'yapıştır']:
            self.assertNotRegex(w, denetim.TR_TUR, w)
        for w in ['round', 'Rounds', 'each round']:
            self.assertRegex(w, denetim.EN_ROUND, w)
        for w in ['around', 'ground', 'background', 'rounded']:
            self.assertNotRegex(w, denetim.EN_ROUND, w)

    def test_yasakli_bul_baglam(self):
        self.assertEqual(denetim.yasakli_bul('Kayıt noktası al'), [])
        self.assertEqual(len(denetim.yasakli_bul('Yeni tur başladı. Next round')), 2)

    def test_cevrilemeyen_sinif(self):
        with self.assertRaises(ValueError):
            denetim.py_kalip(r'\p{Lu}')


class Konsol(unittest.TestCase):
    A = 'http://127.0.0.1:5000'

    def test_beklenen_ve_beklenmeyen(self):
        b = denetim.konsol_beklenen_mi
        self.assertTrue(b('error', 'Failed to load resource: net::ERR_FAILED', 'https://tile.example/1.png', self.A), 'kesilen dis istek')
        self.assertTrue(b('error', 'Failed to load resource: 404', self.A + '/mymaps/glyph/1591.png', self.A), 'ikon vekili')
        self.assertFalse(b('error', 'Failed to load resource: 404', self.A + '/api/x', self.A), 'baska yerel 404')
        self.assertFalse(b('error', 'Uncaught TypeError: x', self.A + '/js/main.js', self.A))
        self.assertTrue(b('log', 'herhangi', '', self.A))
        self.assertTrue(b('warning', 'uyari', '', self.A))


class TarayiciSecimi(unittest.TestCase):
    """v19 1. gecis U-4: --tarayici ve Firefox cerceve metni."""

    def test_degerli_secenek(self):
        self.assertEqual(kos.degerli_ayikla(['s04'])[:2], ({'--tarayici': 'chromium'}, ['s04']))
        self.assertEqual(kos.degerli_ayikla(['--tarayici', 'firefox', 's03', '--json'])[:2], ({'--tarayici': 'firefox'}, ['s03', '--json']))
        self.assertEqual(kos.degerli_ayikla(['--tarayici=webkit'])[:2], ({'--tarayici': 'webkit'}, []))
        self.assertTrue(kos.degerli_ayikla(['--tarayici', 'opera'])[2], 'bilinmeyen motor')
        self.assertTrue(kos.degerli_ayikla(['--tarayici'])[2], 'degersiz')
        self.assertTrue(kos.degerli_ayikla(['--tarayici', '--json'])[2], 'deger yerine secenek')

    def test_firefox_cerceve_metni(self):
        dogru = '42["patch",{"name":"Beyrut (Başkent)"}]'
        bozuk = dogru.encode('utf-8').decode('latin-1')
        self.assertNotEqual(bozuk, dogru)
        self.assertEqual(ortak.cerceve_metni(bozuk, 'firefox'), dogru)
        self.assertEqual(ortak.cerceve_metni(dogru, 'firefox'), dogru, 'zaten dogru metin degismez')
        self.assertEqual(ortak.cerceve_metni(bozuk, 'chromium'), bozuk, 'yalniz firefox')
        self.assertEqual(ortak.cerceve_metni(dogru.encode('utf-8'), 'webkit'), dogru)


class Kaydirma(unittest.TestCase):
    def test_yeniden_cizilen_ogede_sinirli_dener(self):
        def sinif(hata, mesaj):
            class L:
                n = 0

                def scroll_into_view_if_needed(self, **kw):
                    L.n += 1
                    if L.n <= hata:
                        raise RuntimeError(mesaj)
                    return 'tamam'
            ortak.kaydirma_dayanikli(L)
            return L
        a = sinif(2, 'Element is not attached to the DOM')
        self.assertEqual((a().scroll_into_view_if_needed(), a.n), ('tamam', 3))
        b = sinif(99, 'Element is not attached to the DOM')
        self.assertRaises(RuntimeError, b().scroll_into_view_if_needed)
        self.assertEqual(b.n, 5, 'durmadan yeniden cizilen ekran yine duser')
        c = sinif(1, 'Timeout')
        self.assertRaises(RuntimeError, c().scroll_into_view_if_needed)
        self.assertEqual(c.n, 1)


class KomutSatiri(unittest.TestCase):
    def test_senaryo_kaydi_ve_secim(self):
        hepsi = kos.senaryolari_bul()
        cekirdek = [s.ad for s in hepsi if s.cekirdek]
        self.assertEqual(len(cekirdek), 12, cekirdek)
        self.assertEqual(sorted(s.ad for s in hepsi if not s.cekirdek and not s.basarim), ['s08', 's09', 's10', 's11', 's18', 's19', 's20', 's21', 's22', 's23', 's24', 's25', 's26', 's27', 's28', 's29', 's30', 's31', 's32', 's33', 's34', 's39', 's41', 's42', 's43', 's44', 's45', 's46', 's47', 's48', 's49', 's50', 's51', 's52', 's53', 's54', 's55', 's56', 's57', 's58', 's59', 's63', 's64', 's65'])  # v51: s65 katman sirasi; v49: s63 delege ekrani, s64 yan yana acilan birlikler; SPEC-v47: s56 birlikte silinen ulkeler; SPEC-v46: s51 birligin gideri ve odeyen ulke, s52 murettebat, cevrilen birlik ve esirler, s53 ekonomide buyuk olayin sonucu, s54 gercekci savas, s55 yeni ulkeler ve isgalin vergisi; SPEC-v43, v44: s47 gercek ulkeler resmi verilerle, s48 savasin gunluk isleri, s49 anlasmalar, yaklasan isler, haber ve yardim, s50 ulkenin gidisi; SPEC-v42: s44 hazir olaylar, s45 ulkeleri kur ve kim oynuyor, s46 ilk birlik ve katalog; SPEC-v41: s41 savasin ulkelere etkisi, s42 toprak ve isgal, s43 siyaset ve ulkeler arasi; SPEC-v39: s39 kur tahtasi ve dovizli borc; SPEC-v36: s34 etki; SPEC-v35: s33 hukumet karti; SPEC-v31: s32 katman icinde sira; SPEC-v29: s31 il aktarma; SPEC-v20: s20 hazir katalog; SPEC-v21: s21 kamikaze; SPEC-v22: s22 hava grubu; SPEC-v23: s23 ikinci yedek; v24: s24 taraflar, s25 eski komitede taraflar, s26 taraf penceresi; SPEC-v25: s27 bolme, s28 komutanlik, s29 cephe, s30 kisayol
        self.assertEqual([s.ad for s in kos.secim_yap(hepsi, ['--cekirdek'])[0]], cekirdek)
        self.assertEqual(kos.secim_yap(hepsi, ['s04', 's13'])[0][1].ad, 's13')
        self.assertTrue(kos.secim_yap(hepsi, ['s99'])[1], 'bilinmeyen ad hata verir')
        # basarim isaretli senaryo (s17, SPEC-v18 5) varsayilan kosuya girmez, adiyla ya da --basarim ile girer
        self.assertEqual([s.ad for s in hepsi if s.basarim], ['s17'])
        self.assertNotIn('s17', [s.ad for s in kos.secim_yap(hepsi, [])[0]])
        self.assertNotIn('s17', [s.ad for s in kos.secim_yap(hepsi, ['--cekirdek'])[0]])
        self.assertIn('s17', [s.ad for s in kos.secim_yap(hepsi, ['--basarim'])[0]])
        self.assertEqual([s.ad for s in kos.secim_yap(hepsi, ['s17'])[0]], ['s17'])
        for s in hepsi:
            self.assertRegex(s.dosya, rf'^{s.ad}_[a-z][a-z0-9]*\.py$')

    def test_s18_sayaci_prototipte(self):
        # 2. gecis D-1: WebKit navigator.locks sarmalayicisini cop toplayicidan sonra yeniden uretir; ornege eklenen
        # request kaybolur ve kazanan sayilmaz. Sayac LockManager.prototype uzerinde kurulmali, ornekte degil.
        mod = {s.ad: s for s in kos.senaryolari_bul()}['s18'].kos.__globals__
        js = mod['SAYAC_JS']
        self.assertIn('LockManager.prototype', js)
        self.assertNotRegex(js, r'navigator\.locks\s*;|L\.request\s*=', 'ornek uzerinde sarmalama yok')
        self.assertIn('OscillatorNode.prototype', js)
        self.assertIn('BroadcastChannel.prototype', js)

    def test_cikis_kodu_ve_tablo(self):
        S = kos.Sonuc
        self.assertEqual(kos.cikis_kodu([S('s01', ('a', 'b'))]), 0)
        self.assertEqual(kos.cikis_kodu([S('s01', ('a', 'b')), S('s02', ('a', 'b'), durum='dustu')]), 1)
        self.assertEqual(kos.cikis_kodu([S('s01', ('a', 'b'), durum='dustu'), S('s02', ('a', 'b'), durum='guvenlik')]), 4)
        self.assertEqual(kos.cikis_kodu([S('s01', ('a', 'b'), durum='kesildi')]), 1)
        t = kos.ozet_tablo([S('s01', ('a', 'b'), sure_ms=1234, sinir=2, sayac={'csp': 1}, engellenen=3)]).splitlines()
        self.assertTrue(t[0].startswith('| Senaryo / Scenario |'))
        self.assertIn('| s01 ', t[2])
        self.assertIn('1.2 sn', t[2])
        self.assertIn('0, 3', t[2])
        self.assertEqual(len({len(x) for x in t}), 1, 'satirlar ayni genislikte')

    def test_sinir_satiri_senaryoyu_dusurur(self):
        """D-2 (SPEC-v18 8 madde 1): sunucu gunlugunde sinir satiri varsa senaryo duser; izinli senaryo haric."""
        S, Sen = kos.Sonuc, kos.Senaryo
        sen = Sen('s03', ('a', 'b'), kos=None)
        r = kos.sinir_karari(S('s03', ('a', 'b'), sinir=2), sen, '[sınır] komite s_1 profil p_1 ip 127.0.0.1: yumuşak kademe')
        self.assertEqual(r.durum, 'dustu')
        self.assertIn('2', r.neden)
        self.assertIn('yumuşak kademe', r.neden)
        self.assertIn('limit lines', r.neden)
        self.assertEqual(kos.cikis_kodu([r]), 1)
        self.assertEqual(kos.sinir_karari(S('s03', ('a', 'b'), sinir=0), sen, '').durum, 'gecti')
        izinli = Sen('s99', ('a', 'b'), kos=None, sinir_izni=True)
        self.assertEqual(kos.sinir_karari(S('s99', ('a', 'b'), sinir=3), izinli, 'x').durum, 'gecti')
        once = S('s03', ('a', 'b'), sinir=1, durum='dustu', neden='ilk neden')
        self.assertEqual(kos.sinir_karari(once, sen, 'x').neden, 'ilk neden', 'once dusen senaryonun nedeni korunur')
        # kayitli senaryolarin hicbiri sinir izni almaz
        self.assertEqual([s.ad for s in kos.senaryolari_bul() if s.sinir_izni], [])


if __name__ == '__main__':
    unittest.main()
