// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v18 3 (K1): tarayici deneme takiminin Python gerektirmeyen testleri.
// Zararsiz egitim yazilimi. Sinananlar: demo hesaplarinin besinin tutarliligi (yalniz sayi ve kullanici adiyla raporlanir,
// sifre ciktiya basilmaz; K-12, U-5); tools/duman/sunucu.mjs'in gercek surec davranisi (hazir satiri, veri koku ters
// yonden, dis istek kesik, ZORBY_ ortami silinir, standart girdi kapaninca temiz kapanis; K-9, K-11, K-24); guvenlik
// bekcilerinin retleri (cikis 4; K-8); kos.mjs ve hazirla.mjs saf kararlari; statik bekciler; Python'daki yasakli
// sozcuk kaliplarinin test/v17-adlandirma.test.js kaliplariyla ayni metin olmasi (U-4).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { io } from 'socket.io-client';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const DUMAN = 'tools/duman';
const SUNUCU = path.join(ROOT, DUMAN, 'sunucu.mjs');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== '__pycache__') walk(rel, out); } else out.push(rel);
  }
  return out;
}
const DUMAN_FILES = walk(DUMAN);

// ---------------------------------------------------------------- hesaplar (U-5, K-12)

// Python ayristiricisinin kalibi ortak.py'den okunur: test, takimin gercekte kullandigi kalibi sinar
function pythonHesapKalibi() {
  const m = /^HESAP_SATIRI = re\.compile\(r'(.*)'\)$/m.exec(read(`${DUMAN}/ortak.py`));
  assert.ok(m, 'ortak.py HESAP_SATIRI bulundu');
  return new RegExp(m[1]);
}

test('seed_demo.mjs: basliktaki bes hesap prof(...) ve adminUsername/adminPassword ile birebir (sayi ve ad raporlanir)', () => {
  const src = read('tools/seed_demo.mjs');
  const re = pythonHesapKalibi();
  const baslik = new Map();
  for (const ln of src.split('\n')) {
    const m = re.exec(ln.replace(/\r$/, ''));
    if (m) baslik.set(m[1], m[2]);
  }
  const kod = new Map();
  for (const m of src.matchAll(/await prof\('([^']+)', '([^']+)'/g)) kod.set(m[1], m[2]);
  const admin = /adminUsername: '([^']+)',\s*adminPassword: '([^']+)'/.exec(src);
  assert.ok(admin, 'komite acilisinda adminUsername/adminPassword');
  kod.set(admin[1], admin[2]);
  // Esitlik sayi ve kullanici adiyla raporlanir: dusse de cikti sifre tasimaz (K-12)
  const eslesmeyen = [...new Set([...baslik.keys(), ...kod.keys()])].filter((u) => baslik.get(u) !== kod.get(u)).sort();
  assert.equal(baslik.size, 5, `baslikta ${baslik.size}/5 hesap: ${[...baslik.keys()].join(', ')}`);
  assert.equal(kod.size, 5, `kodda ${kod.size}/5 hesap (4 prof + 1 admin)`);
  assert.equal(eslesmeyen.join(', '), '', `eslesmeyen kullanici adlari: ${eslesmeyen.join(', ')}`);
});

test('K-12: hesap testi ve takim ciktisi sifre metni basmaz (kaynakta sifre listesi yazdirilmaz)', () => {
  const src = read('test/v18-duman.test.js');
  for (const m of read('tools/seed_demo.mjs').matchAll(/await prof\('[^']+', '([^']+)'/g)) {
    assert.ok(!src.includes(m[1]), 'bu test dosyasi demo sifresi icermez');
  }
  const kos = read(`${DUMAN}/kos.py`);
  assert.match(kos, /ortak\.maskele\(/, 'dusus nedeni maskelenir');
  assert.match(read(`${DUMAN}/ortak.py`), /maskele\('\\n'\.join\(satirlar\), sifreler\)/, 'konsol satirlari da maskelenir');
});

// ---------------------------------------------------------------- sunucu.mjs gercek surec

function gecici(onek = 'zorby-duman-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), onek));
}

function temizOrtam(extra = {}) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^ZORBY_/i.test(k) || k === 'PORT' || k === 'HOST') delete env[k];
  return { ...env, ...extra };
}

function baslat(args, env = temizOrtam()) {
  const p = spawn(process.execPath, [SUNUCU, ...args], { cwd: ROOT, env, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
  const satirlar = [];
  const hata = [];
  let buf = '';
  const bekleyen = [];
  p.stdout.setEncoding('utf8');
  p.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const s = buf.slice(0, i).replace(/\r$/, '');
      buf = buf.slice(i + 1);
      satirlar.push(s);
      for (const b of [...bekleyen]) if (b.kosul(s)) { bekleyen.splice(bekleyen.indexOf(b), 1); b.coz(s); }
    }
  });
  p.stderr.setEncoding('utf8');
  p.stderr.on('data', (d) => hata.push(d));
  const cikis = new Promise((resolve) => p.on('exit', (code) => resolve(code)));
  const satirBekle = (kosul, ms = 15000) => new Promise((resolve, reject) => {
    const var_ = satirlar.find(kosul);
    if (var_) { resolve(var_); return; }
    const t = setTimeout(() => reject(new Error(`satir gelmedi: ${hata.join('').slice(-300)}`)), ms);
    bekleyen.push({ kosul, coz: (s) => { clearTimeout(t); resolve(s); } });
  });
  return { p, satirlar, hata, cikis, satirBekle };
}

const json = (s) => { try { return JSON.parse(s); } catch { return null; } };
const ayni = (a, b) => fs.realpathSync.native(a).toLowerCase() === fs.realpathSync.native(b).toLowerCase();

test('sunucu.mjs: hazir satiri, veri koku gecici klasor (K-9), dis istek kesik, ZORBY_ ortami gorulmez (K-11), temiz kapanis', async (t) => {
  const dir = gecici();
  const baska = gecici('zorby-v18-baska-');
  t.after(() => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(baska, { recursive: true, force: true }); });
  // Kullanicinin kabugundan sizabilecek degiskenler: hicbiri sunucuya ulasmamali
  const env = temizOrtam({
    ZORBY_DATA_DIR: baska, ZORBY_SOCKETS_PER_TOKEN: '1', ZORBY_EVENT_LIMIT_SCALE: '0',
    ZORBY_SETUP_KEY: 'buraya-uzun-rastgele-bir-anahtar-yazin', PORT: '3077', HOST: '0.0.0.0',
  });
  const s = baslat(['--veri', dir], env);
  const soketler = [];
  // Iddia dusse de surec ve soket kalmasin: yalniz bu testin baslattigi alt surec durdurulur
  t.after(() => {
    for (const c of soketler) c.close();
    if (s.p.exitCode === null) { s.p.stdin.end(); s.p.kill(); }
  });
  const hazir = json(await s.satirBekle((x) => json(x) && json(x).ready));
  assert.equal(hazir.ready, true);
  assert.ok(Number.isInteger(hazir.port) && hazir.port > 0, 'port');
  assert.ok(![3077, 3215, 3216, 3217].includes(hazir.port), 'yasakli port degil');
  assert.ok(ayni(hazir.veri, dir), 'sunucunun actigi veri koku gecici klasor (ters yonden kanit)');
  assert.equal(fs.readdirSync(baska).length, 0, 'ortamdaki ZORBY_DATA_DIR hic kullanilmadi');
  assert.ok(fs.existsSync(path.join(dir, '.lock')), 'kilit gecici klasorde');
  const base = `http://127.0.0.1:${hazir.port}`;
  const info = await (await fetch(`${base}/api/info`)).json();
  assert.equal(info.name, 'Zorby Map');
  assert.equal(info.sessionCount, 0);
  const glyph = await fetch(`${base}/mymaps/glyph/1591.png`);
  assert.equal(glyph.status, 404, 'ikon vekilinin dis istegi kesik');
  await glyph.arrayBuffer();
  // ZORBY_SOCKETS_PER_TOKEN=1 sizsaydi ikinci soket reddedilirdi: iki soket de durum alir
  const created = await (await fetch(`${base}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Duman', nameEn: '', adminUsername: 'duman_masa', adminPassword: 'duman-gecici-1', adminDisplayName: 'D', adminDisplayNameEn: '' }),
  })).json();
  assert.ok(created.token, 'yerel istek kurulum anahtari istemeden komite acar (setupKey acikca bos)');
  const sock = () => new Promise((resolve, reject) => {
    const c = io(base, { auth: { token: created.token }, query: { zt: created.token }, transports: ['websocket'], reconnection: false, forceNew: true });
    soketler.push(c);
    const tm = setTimeout(() => { c.close(); reject(new Error('durum gelmedi')); }, 5000);
    c.once('state', () => { clearTimeout(tm); resolve(c); });
    c.once('connect_error', (e) => { clearTimeout(tm); c.close(); reject(e); });
  });
  const a = await sock();
  const b = await sock();
  a.close();
  b.close();
  const t0 = Date.now();
  s.p.stdin.end();
  const kod = await s.cikis;
  assert.equal(kod, 0, `cikis kodu ${kod}: ${s.hata.join('').slice(-200)}`);
  assert.ok(Date.now() - t0 < 3000, `kapanis ${Date.now() - t0} ms`);
  const kapanis = json(s.satirlar.find((x) => x.startsWith('{"closed"')));
  assert.equal(kapanis.unsaved, 0);
  assert.ok(kapanis.blocked >= 1, `kesilen dis istek sayaci ${kapanis.blocked}`);
  assert.ok(!fs.existsSync(path.join(dir, '.lock')), 'kilit kalkti');
});

test('D-4: sunucu.mjs standart girdi kapaninca (Python sert kesilse de) kendi veri kokunu siler; reddettigi klasore dokunmaz', async (t) => {
  const dir = gecici();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = baslat(['--veri', dir]);
  t.after(() => { if (s.p.exitCode === null) { s.p.stdin.end(); s.p.kill(); } });
  const hazir = json(await s.satirBekle((x) => json(x) && json(x).ready));
  assert.ok(ayni(hazir.veri, dir));
  // komite dosyasi olussun (sert kesilen kosuda kalan klasorun icerigi)
  const created = await (await fetch(`http://127.0.0.1:${hazir.port}/api/sessions`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Duman', nameEn: '', adminUsername: 'duman_masa', adminPassword: 'duman-gecici-1', adminDisplayName: 'D', adminDisplayNameEn: '' }),
  })).json();
  assert.ok(created.token);
  s.p.stdin.end(); // Python sureci olunce de stdin boyle kapanir
  assert.equal(await s.cikis, 0, s.hata.join('').slice(-200));
  assert.equal(fs.existsSync(dir), false, 'veri koku silindi');
  // reddedilen (bos olmayan) klasor yerinde kalir
  const dolu = gecici();
  t.after(() => fs.rmSync(dolu, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dolu, 'x.txt'), 'x');
  const r = baslat(['--veri', dolu]);
  assert.equal(await r.cikis, 4);
  assert.equal(fs.readFileSync(path.join(dolu, 'x.txt'), 'utf8'), 'x', 'reddedilen klasore dokunulmadi');
});

test('sunucu.mjs bekcileri: --veri yok, depo ici, onek yok, bos olmayan, kullanicinin yerel klasoru -> cikis 4', async (t) => {
  const onekSiz = gecici('zorby-v18-onek-');
  const dolu = gecici();
  fs.writeFileSync(path.join(dolu, 'x'), '1');
  t.after(() => { fs.rmSync(onekSiz, { recursive: true, force: true }); fs.rmSync(dolu, { recursive: true, force: true }); });
  const local = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const durumlar = [
    [[], 'veri klasörü verilmedi'],
    [['--veri', path.join(ROOT, 'zorby-duman-depoici')], 'deponun içinde'],
    [['--veri', onekSiz], 'zorby-duman- ile başlamıyor'],
    [['--veri', dolu], 'boş değil'],
    // yalniz metin karsilastirmasi: bu yol ne olusturulur ne okunur
    [['--veri', path.join(local, 'ZorbyMap', 'zorby-duman-x')], 'yerel Zorby Map klasörü'],
    [['--veri', 'zorby-duman-goreli'], 'mutlak yol değil'],
  ];
  for (const [args, neden] of durumlar) {
    const s = baslat(args, temizOrtam({ LOCALAPPDATA: local }));
    const kod = await s.cikis;
    assert.equal(kod, 4, `${args.join(' ')}: cikis ${kod}`);
    assert.match(s.hata.join(''), new RegExp(neden), args.join(' '));
    assert.match(s.hata.join(''), /Safety: /, 'iki dilli');
  }
  assert.equal(fs.readdirSync(onekSiz).length, 0, 'reddedilen klasore yazilmadi');
});

test('sunucu.mjs saf bekci: veriKokuDenetle ve portGuvenliMi', async () => {
  const { veriKokuDenetle, portGuvenliMi, YASAK_PORTLAR } = await import('../tools/duman/sunucu.mjs');
  assert.deepEqual([...YASAK_PORTLAR], [3077, 3215, 3216, 3217]);
  for (const p of YASAK_PORTLAR) assert.equal(portGuvenliMi(p), false, String(p));
  assert.equal(portGuvenliMi(0), false);
  assert.equal(portGuvenliMi(51234), true);
  const env = { LOCALAPPDATA: 'C:\\Users\\x\\AppData\\Local' };
  const fsYok = { statSync: () => { throw new Error('dokunulmamali'); } };
  const r = veriKokuDenetle('C:\\Users\\x\\AppData\\Local\\ZorbyMap\\zorby-duman-a', { depo: 'C:\\wt\\depo', env, platform: 'win32', fsImpl: fsYok });
  assert.equal(r.ok, false, 'kullanicinin klasoru diske dokunmadan reddedilir');
  const r2 = veriKokuDenetle('c:/users/X/appdata/local/zorbymap/zorby-duman-a', { depo: 'C:\\wt\\depo', env, platform: 'win32', fsImpl: fsYok });
  assert.equal(r2.ok, false, 'buyuk/kucuk harf ve ayirac farki');
  const r3 = veriKokuDenetle('C:\\wt\\depo\\x\\zorby-duman-a', { depo: 'C:\\wt\\depo', env, platform: 'win32', fsImpl: fsYok });
  assert.equal(r3.ok, false, 'depo ici');
});

// ---------------------------------------------------------------- kos.mjs ve hazirla.mjs

test('kos.mjs: Python arama sirasi, ilk calisan secilir, ortam eksikse 2', async () => {
  const { pythonAdaylari, pythonSec, ortamKarari, CIKIS } = await import('../tools/duman/kos.mjs');
  assert.deepEqual(pythonAdaylari({}, 'win32'), [['python', []], ['python3', []], ['py', ['-3']]]);
  assert.deepEqual(pythonAdaylari({}, 'linux'), [['python', []], ['python3', []]]);
  assert.deepEqual(pythonAdaylari({ ZORBY_PYTHON: 'C:\\py\\python.exe' }, 'win32'), [['C:\\py\\python.exe', []]], 'acik yol yalniz kendisi');
  const denenen = [];
  const sec = pythonSec(pythonAdaylari({}, 'win32'), (k) => { denenen.push(k); return k === 'python3' ? { status: 0, stdout: '3\n' } : { status: 9009, stdout: '' }; });
  assert.deepEqual(sec, ['python3', []]);
  assert.deepEqual(denenen, ['python', 'python3']);
  assert.equal(pythonSec([['python', []]], () => ({ status: 0, stdout: '2' })), null, 'Python 2 kabul edilmez');
  assert.equal(ortamKarari(null, false).kod, CIKIS.ortam);
  assert.equal(ortamKarari(['python', []], false).kod, 2);
  assert.match(ortamKarari(['python', []], false).en, /does not install them/);
  assert.equal(ortamKarari(['python', []], true), null);
  assert.deepEqual({ ...CIKIS }, { tamam: 0, dustu: 1, ortam: 2, kullanim: 3, guvenlik: 4 });
});

test('D-1: kos.mjs Python yoklamasi Python Install Manager\'in kendiliginden kurulumunu kapatir (yoklama ve kos.py ortami)', async () => {
  const { dene, yoklamaOrtami } = await import('../tools/duman/kos.mjs');
  // pymanager.json: "automatic_install": "%PYTHON_MANAGER_AUTOMATIC_INSTALL%"; kullanici acmis olsa da yoklamada kapali
  assert.equal(yoklamaOrtami({}).PYTHON_MANAGER_AUTOMATIC_INSTALL, 'false');
  assert.equal(yoklamaOrtami({ PYTHON_MANAGER_AUTOMATIC_INSTALL: 'true', A: '1' }).PYTHON_MANAGER_AUTOMATIC_INSTALL, 'false');
  assert.equal(yoklamaOrtami({ A: '1' }).A, '1', 'oteki degiskenler korunur');
  // yoklama surecinin gercekten gordugu ortam: "python" yerine Node'u aday gibi calistirir
  const r = dene(process.execPath, ['-e', 'process.stdout.write(String(process.env.PYTHON_MANAGER_AUTOMATIC_INSTALL))']);
  assert.equal(r.status, 0);
  assert.equal(r.stdout, 'false', 'yoklama alt sureci kurulumu kapali ortamla calisir');
  // kos.py'yi baslatan spawn da ayni ortamla
  const src = read(`${DUMAN}/kos.mjs`);
  assert.match(src, /spawn\(python\[0\], \[\.\.\.python\[1\], '-I', '-B', betik, \.\.\.process\.argv\.slice\(2\)\], \{[^}]*env: yoklamaOrtami\(\)/);
});

test('kos.mjs gercek surec: ZORBY_PYTHON yoksa 2 sn icinde cikis 2, iki dilli ileti', async () => {
  const t0 = Date.now();
  const p = spawn(process.execPath, [path.join(ROOT, DUMAN, 'kos.mjs')], {
    cwd: ROOT, env: temizOrtam({ ZORBY_PYTHON: path.join(os.tmpdir(), 'zorby-duman-python-yok.exe') }), stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true,
  });
  let err = '';
  p.stderr.on('data', (d) => { err += d; });
  const kod = await new Promise((resolve) => p.on('exit', resolve));
  assert.equal(kod, 2);
  assert.ok(Date.now() - t0 < 2000, `${Date.now() - t0} ms`);
  assert.match(err, /Python bulunamadı/);
  assert.match(err, /Python was not found/);
});

test('hazirla.mjs: adres bekcisi (yalniz 127.0.0.1 ve bildirilen port; 3077 ve 3215-3217 yok), tarif kaydi, cikis kodlari', async () => {
  const { adresDenetle, tarifEkle, TARIFLER, CIKIS } = await import('../tools/duman/hazirla.mjs');
  assert.equal(adresDenetle('http://127.0.0.1:51234').ok, true);
  for (const a of ['', undefined, 'http://localhost:51234', 'http://127.0.0.1', 'https://127.0.0.1:51234', 'http://127.0.0.1:3077',
    'http://127.0.0.1:3215', 'http://127.0.0.1:3216', 'http://127.0.0.1:3217', 'http://127.0.0.1:51234/']) {
    assert.equal(adresDenetle(a).ok, false, String(a));
  }
  assert.ok(['islemler', 'kayitNoktalari', 'grupKimligi'].every((k) => TARIFLER.has(k)));
  // K3'un buyuk komite tarifi sona ayri islev olarak eklenir; kayit ad kuralina uyar
  tarifEkle('buyukKomiteDeneme', async () => ({}));
  assert.ok(TARIFLER.has('buyukKomiteDeneme'));
  TARIFLER.delete('buyukKomiteDeneme');
  assert.throws(() => tarifEkle('1kotu', () => {}));
  assert.equal(CIKIS.guvenlik, 4);
  const kos = (args) => new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, DUMAN, 'hazirla.mjs'), ...args], { cwd: ROOT, env: temizOrtam(), stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d; });
    p.stdin.end('{}');
    p.on('exit', (code) => resolve({ code, err }));
  });
  assert.equal((await kos([])).code, 4, 'adres yok');
  assert.equal((await kos(['http://localhost:3077', 'islemler'])).code, 4, '3077');
  const bilinmeyen = await kos(['http://127.0.0.1:51234', 'yokBoyleTarif']);
  assert.equal(bilinmeyen.code, 3, 'bilinmeyen tarif baglanmadan reddedilir');
});

// ---------------------------------------------------------------- statik bekciler

test('statik bekciler: tools/duman icinde sabit bekleme, toplu surec oldurme, iz, --zorla, acik olmayan seed adresi yok', () => {
  const kaynaklar = DUMAN_FILES.filter((f) => /\.(py|mjs|js)$/.test(f));
  assert.ok(kaynaklar.length >= 20, `dosya sayisi ${kaynaklar.length}`);
  for (const f of kaynaklar) {
    const src = read(f);
    for (const yasak of ['time.sleep', 'taskkill', 'Stop-Process', 'tracing.start', '.tracing', '--zorla', 'bypass_csp', 'get_by_text(']) {
      if (yasak === 'get_by_text(' && f.endsWith('secici.py')) continue;
      assert.ok(!src.includes(yasak), `${f}: ${yasak}`);
    }
    src.split('\n').forEach((ln, i) => {
      // D-5: kosulsuz sabit bekleme yok; tek istisna ortak.bekle'nin kosul yoklamasindaki kisa ara
      if (ln.includes('wait_for_timeout(')) {
        assert.ok(f.endsWith('ortak.py') && /^\s+sayfa\.wait_for_timeout\(25\)\s*$/.test(ln.replace(/\r$/, '')), `${f}:${i + 1} sabit bekleme`);
      }
      // 3077 yalniz ret listesinde ya da yorumda gecer; hicbir adres onu hedeflemez
      if (ln.includes('3077') && !/^\s*(\/\/|#)/.test(ln)) {
        assert.match(ln, /YASAK_PORTLAR|for p in \(3077|\[3077, 3215, 3216, 3217\]|adresDenetle|'http:\/\/127\.0\.0\.1:3077'/, `${f}:${i + 1} 3077 yalniz ret listesinde`);
      }
      assert.doesNotMatch(ln, /localhost:3077/, `${f}:${i + 1} 3077'ye adres`);
    });
  }
  // seed her zaman acik adresle: _node ilk arguman olarak self.adres verir; adres bekcisi once calisir
  const ortak = read(`${DUMAN}/ortak.py`);
  assert.match(ortak, /self\._node\(DEPO \/ 'tools' \/ 'seed_demo\.mjs', \[\]\)/);
  assert.match(ortak, /if not adres_guvenli_mi\(self\.adres, self\.port\):\s*\n\s*raise GuvenlikHatasi/);
  assert.match(ortak, /\['node', str\(betik\), self\.adres, \*args\]/);
  assert.match(ortak, /env=temiz_ortam\(\)/, 'alt surecler temiz ortamla (K-11)');
  // kanit ayri onekte; temizlik yalniz kilitli zorby-duman- klasorleri (K-10)
  assert.match(ortak, /KANIT_ONEK = 'zorby-kanit-'/);
  assert.match(ortak, /kilit = klasor \/ KILIT/);
  // sunucu.mjs: port 0, yalniz 127.0.0.1, CSP acik, kurulum anahtari acikca bos (K-11, K-24)
  const sunucu = read(`${DUMAN}/sunucu.mjs`);
  assert.match(sunucu, /port: 0, host: '127\.0\.0\.1', quiet: true, dataDir: veri, csp: true/);
  assert.match(sunucu, /setupKey: '', setupKeyLocal: true/);
  assert.match(sunucu, /if \(\/\^ZORBY_\/i\.test\(k\)\) delete process\.env\[k\]/);
});

test('package.json: duman scripti var, test scripti ve bagimlilik listeleri degismedi', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts.duman, 'node tools/duman/kos.mjs');
  // SPEC-v23: ortam-temiz, kullanicinin kalici ZORBY_BACKUP_DIR / ZORBY_DATA_DIR degiskenlerini testlerden uzak tutar. v34: ikinci,
  // seri basarim asamasi (test/basarim/, takimin kendi yuku olmadan; test/v34-basarim-asama.test.js) ve o da ortam-temiz ile
  assert.equal(pkg.scripts.test, 'node --import ./test/ortam-temiz.mjs --test "test/*.test.js" && node --import ./test/ortam-temiz.mjs --test --test-concurrency=1 "test/basarim/*.test.js"');
  assert.deepEqual(Object.keys(pkg.scripts), ['start', 'test', 'paketle', 'duman']);
  assert.deepEqual(pkg.dependencies, {
    '@geoman-io/leaflet-geoman-free': '^2.20.6', '@turf/turf': '^7.4.0', express: '^4.22.3', leaflet: '^1.9.4', 'socket.io': '^4.8.4',
  });
  assert.deepEqual(pkg.devDependencies, { 'socket.io-client': '^4.8.4' });
  // 1. gecis P-5: paketten acilan kopyada .gitignore yoktur (tools/paketle.mjs noktali yollari almaz)
  if (fs.existsSync(path.join(ROOT, '.gitignore'))) assert.match(read('.gitignore'), /^__pycache__\/$/m);
});

test('U-4: Python yasakli sozcuk kaliplari test/v17-adlandirma.test.js ile ayni metin', () => {
  const v17 = read('test/v17-adlandirma.test.js');
  const tr = /^const TR_TUR = \/(.*)\/u;$/m.exec(v17)[1];
  const en = /^const EN_ROUND = \/(.*)\/;$/m.exec(v17)[1];
  const py = read(`${DUMAN}/denetim.py`);
  assert.equal(/^TR_TUR_KAYNAK = r'(.*)'$/m.exec(py)[1], tr);
  assert.equal(/^EN_ROUND_KAYNAK = r'(.*)'$/m.exec(py)[1], en);
});

test('takim dosyalari: baglam notu ilk satirda, LF satir sonu, on iki cekirdek, on bir ek ve bir basarim senaryosu', () => {
  for (const f of DUMAN_FILES) {
    const src = read(f);
    assert.ok(!src.includes('\r\n'), `${f} LF`);
    assert.match(src.split('\n')[0], /^(\/\/|#) Zorby Map: kurgusal Model BM kriz haritasi\. /, `${f} baglam notu`);
  }
  const senaryolar = DUMAN_FILES.filter((f) => /\/senaryolar\/s\d\d_[a-z][a-z0-9]*\.py$/.test(f));
  const cekirdek = senaryolar.filter((f) => /cekirdek=True/.test(read(f)));
  assert.equal(cekirdek.length, 12, cekirdek.join(', '));
  assert.equal(senaryolar.length, 57); // v51: s65 katman sirasi; v49: s63 delege ekrani, s64 yan yana acilan birlikler; SPEC-v47: s56 birlikte silinen ulkelerin topragi, s57 ulkeden ulkeye para ve borcun yuku, s58 teslim alma, s59 dokunma olcusu; SPEC-v46: s51 birligin gideri ve odeyen ulke, s52 murettebat, cevrilen birlik ve esirler, s53 ekonomide buyuk olayin sonucu, s54 savas raporu ve telefon, s55 yeni ulkeler ve isgalin vergisi; SPEC-v43, v44: s47 gercek ulkeler resmi verilerle, s48 savasin gunluk isleri, s49 anlasmalar, yaklasan isler, haber ve yardim, s50 ulkenin gidisi; SPEC-v42: s44 hazir olaylar, s45 ulkeleri kur ve kim oynuyor, s46 ilk birlik ve katalog; SPEC-v41: s41 savasin ulkelere etkisi ve takviye, s42 toprakla ulke durumu ve isgal, s43 siyaset ve ulkeler arasi; SPEC-v39: s39 kur tahtasi ve dovizli borc; SPEC-v36: s34 ikonlarin ulkeye etkisi; SPEC-v35: s33 hukumet karti ve ekonomik tesisler; SPEC-v31: s32 katman icinde sira; SPEC-v29: s31 il aktarma; v19 1. gecis: s18 iki sekmede tek uyari, s19 telefonda Kriz Masasi; SPEC-v20: s20 hazir katalog; SPEC-v21: s21 kamikaze; SPEC-v22: s22 hava grubu; SPEC-v23: s23 ikinci yedek; v24: s24 taraflar, s25 eski komitede taraflar, s26 taraf penceresi; SPEC-v25: s27 bolme, s28 komutanlik, s29 cephe, s30 kisayol
  assert.deepEqual(senaryolar.filter((f) => /basarim=True/.test(read(f))).map((f) => f.split('/').pop()), ['s17_buyuk.py']);
  assert.match(read('test/v18-duman.test.js').split('\n')[0], /^\/\/ Zorby Map: kurgusal Model BM kriz haritasi\. /);
});
