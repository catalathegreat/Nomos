// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; duman takiminin on kosul tarifleri (SPEC-v18 3).
// Bir senaryonun konusu olmayan on kosullar (kayit noktasi, bulten, hazir guncelleme ...) arayuz yerine soketle kurulur.
// Kullanim: node tools/duman/hazirla.mjs http://127.0.0.1:<port> <tarif>
//   standart girdiden JSON: { "kod": "...", "kullanici": "...", "sifre": "...", ...tarifin girdisi }
//   standart ciktiya tek JSON satiri: { "ok": true, "sonuc": ... } ya da { "ok": false, "hata": "..." }
// Adres her zaman acik verilir: yalniz http://127.0.0.1:<port>, port 3077 ve 3215-3217 olamaz (K-8). Adres yoksa ya da
// guvenli degilse 4 koduyla cikar; bilinmeyen tarif 3, tarif hatasi 1.
//
// Yeni tarif (ornek K3'un buyuk komitesi): dosyanin SONUNA ayri, disa acik bir islev yazilir ve tarifEkle ile kaydedilir:
//   export async function buyukKomite(ctx, girdi) { ... ctx.op('items:createMany', {...}) ... return { ... }; }
//   tarifEkle('buyukKomite', buyukKomite);
// Komut satiri girisi modul tamamen degerlendirildikten sonra calisir; sona eklenen kayitlar da gorunur.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { io } from 'socket.io-client';

export const YASAK_PORTLAR = Object.freeze([3077, 3215, 3216, 3217]);
export const CIKIS = Object.freeze({ tamam: 0, hata: 1, kullanim: 3, guvenlik: 4 });

// Adres guvenli mi? { ok, port, neden }
export function adresDenetle(adres) {
  const m = /^http:\/\/127\.0\.0\.1:(\d{1,5})$/.exec(String(adres || '').trim());
  if (!m) return { ok: false, port: 0, neden: 'adres http://127.0.0.1:<port> biçiminde değil / the address is not http://127.0.0.1:<port>' };
  const port = Number(m[1]);
  if (!(port > 0 && port < 65536) || YASAK_PORTLAR.includes(port)) {
    return { ok: false, port, neden: `yasaklı port ${port} / forbidden port ${port}` };
  }
  return { ok: true, port, neden: '' };
}

// Kriz Masasi (ya da verilen hesap) olarak girer, soketi acar. Donen ctx: { adres, op(kind, yuk), state(), kapat() }
export async function baglan({ adres, kod, kullanici, sifre, zamanAsimiMs = 10000 }) {
  const a = adresDenetle(adres);
  if (!a.ok) throw Object.assign(new Error(a.neden), { guvenlik: true });
  const res = await fetch(`${adres}/api/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code: kod, username: kullanici, password: sifre }),
    signal: AbortSignal.timeout(zamanAsimiMs),
  });
  const giris = await res.json().catch(() => ({}));
  if (!res.ok || !giris.token) throw new Error(`giriş reddedildi / sign-in refused (${res.status})`);
  const sock = io(adres, { auth: { token: giris.token }, query: { zt: giris.token }, transports: ['websocket'], reconnection: false });
  let state = null;
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('soket durumu gelmedi / no socket state')), zamanAsimiMs);
    sock.once('state', (s) => { clearTimeout(t); state = s; resolve(); });
    sock.once('connect_error', (e) => { clearTimeout(t); reject(e); });
  });
  sock.on('state', (s) => { state = s; });
  const op = (kind, yuk = {}) => new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`${kind}: yanıt yok / no reply`)), zamanAsimiMs);
    sock.emit('op', { kind, ...yuk }, (r) => {
      clearTimeout(t);
      if (r && r.ok) resolve(r.data);
      else reject(new Error(`${kind}: ${(r && (r.error || r.code)) || 'hata'} / ${(r && (r.errorEn || r.code)) || 'error'}`));
    });
  });
  return { adres, op, state: () => state, kapat: () => sock.close(), giris };
}

export const TARIFLER = new Map();
export function tarifEkle(ad, fn) {
  if (typeof ad !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(ad) || typeof fn !== 'function') throw new Error(`gecersiz tarif: ${ad}`);
  TARIFLER.set(ad, fn);
}

// islemler: { islemler: [{ kind, ...yuk }, ...] } sirayla uygular, her birinin verisini doner
export async function islemler(ctx, girdi) {
  const out = [];
  for (const o of (girdi && girdi.islemler) || []) {
    const { kind, ...yuk } = o;
    out.push(await ctx.op(kind, yuk));
  }
  return out;
}
tarifEkle('islemler', islemler);

// kayitNoktalari: { adlar: [[tr, en], ...] } her ad icin bir kayit noktasi alir; kayitlarin kimliklerini doner
export async function kayitNoktalari(ctx, girdi) {
  const ids = [];
  for (const [name, nameEn] of (girdi && girdi.adlar) || []) {
    const d = await ctx.op('snapshot:create', { name, nameEn: nameEn || '' });
    ids.push(d && (d.snapshot ? d.snapshot.id : d.id));
  }
  return { ids };
}
tarifEkle('kayitNoktalari', kayitNoktalari);

// grupKimligi: { ad } taraf grubunun kimligini durumdan okur (ornek "Kabine B")
export async function grupKimligi(ctx, girdi) {
  const s = ctx.state() || {};
  const g = (s.groups || []).find((x) => x.name === (girdi && girdi.ad) || x.nameEn === (girdi && girdi.ad));
  return { id: g ? g.id : null };
}
tarifEkle('grupKimligi', grupKimligi);

function girdiOku() {
  return new Promise((resolve) => {
    let buf = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (d) => { buf += d; });
    process.stdin.on('end', () => { try { resolve(buf.trim() ? JSON.parse(buf) : {}); } catch { resolve(null); } });
  });
}

async function cli() {
  const [adres, tarif] = process.argv.slice(2);
  const a = adresDenetle(adres);
  if (!a.ok) {
    console.error(`  Güvenlik: ${a.neden.split(' / ')[0]}; tarif çalıştırılmadı.\n  Safety: ${a.neden.split(' / ')[1] || a.neden}; the recipe was not run.`);
    process.exit(CIKIS.guvenlik);
  }
  const fn = TARIFLER.get(tarif);
  if (!fn) {
    console.error(`  Bilinmeyen tarif: ${tarif || '(yok)'}. Bilinenler: ${[...TARIFLER.keys()].join(', ')}\n  Unknown recipe: ${tarif || '(none)'}.`);
    process.exit(CIKIS.kullanim);
  }
  const girdi = await girdiOku();
  if (!girdi) {
    console.error('  Standart girdi JSON değil.\n  Standard input is not JSON.');
    process.exit(CIKIS.kullanim);
  }
  let ctx;
  try {
    ctx = await baglan({ adres, kod: girdi.kod, kullanici: girdi.kullanici, sifre: girdi.sifre });
    const sonuc = await fn(ctx, girdi);
    process.stdout.write(`${JSON.stringify({ ok: true, sonuc })}\n`);
    ctx.kapat();
    process.exit(CIKIS.tamam);
  } catch (e) {
    if (ctx) ctx.kapat();
    process.stdout.write(`${JSON.stringify({ ok: false, hata: String(e && e.message) })}\n`);
    process.exit(e && e.guvenlik ? CIKIS.guvenlik : CIKIS.hata);
  }
}

const anaMi = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
// Modulun geri kalani (sona eklenen tarif kayitlari dahil) degerlendirildikten sonra
if (anaMi) setImmediate(cli);

// SPEC-v18 5 (K3): buyuk komite. girdi: { oge: 2000, katman: 20 }. Demo komitesine sabit tohumla herkese acik katmanlar
// ve 200'luk parcalar halinde isaret, alan, cizgi, cember ve etiket ekler. Doner: { oge, katman, katmanlar }.
export async function buyukKomite(ctx, girdi) {
  const n = Math.min(Number(girdi && girdi.oge) || 2000, 5000);
  const k = Math.min(Number(girdi && girdi.katman) || 20, 50);
  let tohum = 12345;
  const rnd = () => { tohum = (tohum * 1103515245 + 12345) % 2147483648; return tohum / 2147483648; };
  const katmanlar = [];
  for (let i = 0; i < k; i++) {
    katmanlar.push((await ctx.op('layer:create', { layer: { name: `Büyük ${i + 1}`, order: 100 + i, visibility: { mode: 'public' } } })).layer.id);
  }
  const TURLER = ['polygon', 'line', 'circle', 'label'];
  for (let i = 0; i < n; i += 200) {
    const items = [];
    for (let j = i; j < Math.min(n, i + 200); j++) {
      const x = 33 + rnd() * 6;
      const y = 31 + rnd() * 4;
      const type = j % 2 === 0 ? 'marker' : TURLER[(j >> 1) % 4];
      let geometry = { type: 'Point', coordinates: [x, y] };
      if (type === 'polygon') geometry = { type: 'Polygon', coordinates: [[[x, y], [x + 0.05, y], [x + 0.05, y + 0.04], [x, y + 0.04], [x, y]]] };
      if (type === 'line') geometry = { type: 'LineString', coordinates: [[x, y], [x + 0.06, y + 0.03]] };
      const it = { type, layerId: katmanlar[j % k], title: `Öğe ${j + 1}`, geometry, status: 'active' };
      if (type === 'marker') it.icon = { shape: 'circle', color: '#2563eb' };
      if (type === 'circle') it.radiusKm = 3;
      items.push(it);
    }
    await ctx.op('items:createMany', { items });
  }
  return { oge: n, katman: k, katmanlar };
}
tarifEkle('buyukKomite', buyukKomite);

// SPEC-v18 5 (K3): ilgisiz yamalar. girdi: { katman, adet: 5, araMs: 350, nokta: [lng, lat] }. Verilen katmana uzak bir
// noktada adet kadar isaret ekler, sonra her birini biraz kaydirir (2 x adet yama, aralarinda araMs). Doner: { ids }.
export async function ilgisizYamalar(ctx, girdi) {
  const adet = Math.min(Number(girdi && girdi.adet) || 5, 50);
  const ara = Math.min(Number(girdi && girdi.araMs) || 350, 5000);
  const [lng, lat] = (girdi && girdi.nokta) || [38.8, 34.8];
  const bekle = (ms) => new Promise((r) => setTimeout(r, ms));
  const ids = [];
  for (let i = 0; i < adet; i++) {
    const d = await ctx.op('item:create', { item: { type: 'marker', layerId: girdi.katman, title: `Ek ${i + 1}`, geometry: { type: 'Point', coordinates: [lng, lat + i * 0.01] }, icon: { shape: 'circle', color: '#2563eb' } } });
    ids.push(d && (d.item ? d.item.id : d.id));
    await bekle(ara);
  }
  for (let i = 0; i < ids.length; i++) {
    await ctx.op('item:update', { id: ids[i], patch: { geometry: { type: 'Point', coordinates: [lng - 0.1 - i * 0.001, lat] } } });
    await bekle(ara);
  }
  return { ids };
}
tarifEkle('ilgisizYamalar', ilgisizYamalar);
