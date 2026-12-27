// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Gercek ulkelerin resmi verisi (docs/SPEC-v43.md 1).
// Dunya Bankasi'nin ham yanitlarindan public/data/ulke-verisi.json uretir. Ayni girdiden bayt bayt ayni cikti.
//   node tools/ulke-verisi.mjs --ham <klasor> [--cikti public/data/ulke-verisi.json]     uretir (ag istemez)
//   node tools/ulke-verisi.mjs --al --ham <klasor> [GOSTERGE ...]                        ham yanitlari alir (kod yazilmazsa hepsini)
// Ham klasor depoya girmez. Kaynak: api.worldbank.org/v2, WDI ve WGI, CC BY 4.0; istek kimlik bilgisi tasimaz.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REAL_INDICATORS } from '../../shared/gov-real.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const API = 'https://api.worldbank.org/v2';
export const YIL_TABANI = 2016; // daha eski deger kullanilmaz
// Haritanin kodu -> Dunya Bankasi kodu farkli olanlar
export const KOD = Object.freeze({ SSD: 'SDS', XKX: 'KOS', PSE: 'PSX' });
// Kaynagin kendi hatasi olan degerler alinmaz, alan bos kalir (duzeltilmez, tahmin edilmez): GSYIH'nin iki katini asan kamu geliri, gideri
// ya da borcu (Somali: gelir GSYIH'nin 792 kati gorunuyor, birim hatasi) ve sifir kredi faizi (Yeni Zelanda 2025: bos hucre)
const PAY_TAVANI = 200;
const hatali = (kod, v) => (/^GC\..*GD\.ZS$/.test(kod) && v > PAY_TAVANI) || (kod === 'FR.INR.LEND' && !(v > 0));
// Gelir, gider ve faiz odemesi ayni yildan okunur: bu uc gostergenin yil serisi gerekir
export const SERILER = Object.freeze(['GC.REV.XGRT.GD.ZS', 'GC.XPN.TOTL.GD.ZS', 'GC.XPN.INTP.ZS']);

const oku = (ham, ad) => JSON.parse(fs.readFileSync(path.join(ham, `${ad}.json`), 'utf8'));
// Yuzde ve puanlar uc ondalik, kisi ve dolar tam sayi
const sade = (v) => (Math.abs(v) >= 1e5 ? Math.round(v) : Math.round(v * 1000) / 1000);

async function al(ham, kodlar) {
  fs.mkdirSync(ham, { recursive: true });
  const ister = (ad) => !kodlar.length || kodlar.includes(ad);
  const isler = [
    ...(ister('country') ? [['country', `${API}/country?format=json&per_page=400`]] : []),
    ...REAL_INDICATORS.filter((x) => !SERILER.includes(x.code) && ister(x.code)).map((x) => [x.code, `${API}/country/all/indicator/${x.code}?format=json&per_page=400&mrnev=1`]),
    ...SERILER.filter(ister).map((k) => [`${k}.seri`, `${API}/country/all/indicator/${k}?format=json&per_page=20000&date=${YIL_TABANI}:2026`]),
  ];
  for (const [ad, url] of isler) {
    let son = null;
    for (let i = 0; i < 4 && !son; i++) {
      if (i) await new Promise((r) => { setTimeout(r, 2000 * i); });
      const yanit = await fetch(url);
      const metin = await yanit.text();
      try { const j = JSON.parse(metin); if (Array.isArray(j) && Array.isArray(j[1]) && j[0].pages === 1) son = metin; } catch { /* yeniden dene */ }
    }
    if (!son) throw new Error(`Alinamadi: ${ad}`);
    fs.writeFileSync(path.join(ham, `${ad}.json`), son);
    console.log(`${ad}: ${son.length} bayt`);
  }
  if (!kodlar.length) fs.writeFileSync(path.join(ham, 'alma.json'), `${JSON.stringify({ tarih: new Date().toISOString().slice(0, 10) })}\n`);
}

// Ham klasorden veri nesnesi
export function uret(ham) {
  const { tarih } = oku(ham, 'alma');
  const liste = oku(ham, 'country')[1].filter((x) => x.region.id !== 'NA');
  const ulkeler = new Map(liste.map((x) => [x.id, x.incomeLevel.id]));
  const iki = new Map(liste.map((x) => [x.id, x.iso2Code]));
  const guncel = [];
  const satirlar = new Map([...ulkeler.keys()].map((k) => [k, REAL_INDICATORS.map(() => 0)]));
  // iki harfli kod da tutmali: kaynak, Tayvan'in yonetisim puanlarini Suriye'nin uc harfli koduyla (SYR, iki harfli kodu bos) veriyor
  const gecerli = (x) => iki.get(x.countryiso3code) === x.country.id && !hatali(x.indicator.id, x.value) && typeof x.value === 'number' && Number(x.date) >= YIL_TABANI;
  const seriler = Object.fromEntries(SERILER.map((k) => [k, new Map()]));
  REAL_INDICATORS.forEach(({ code }, i) => {
    const seri = SERILER.includes(code);
    const [bas, veri] = oku(ham, seri ? `${code}.seri` : code);
    guncel.push(bas.lastupdated);
    for (const x of veri.filter(gecerli)) {
      if (seri) seriler[code].set(`${x.countryiso3code} ${x.date}`, x.value);
      else satirlar.get(x.countryiso3code)[i] = [sade(x.value), Number(x.date)];
    }
  });
  // gelir, gider ve faiz: ucunun de dolu oldugu en yeni yil; yoksa gelir ile giderin
  const [gelir, gider, faiz] = SERILER.map((k) => seriler[k]);
  for (const [ulke, satir] of satirlar) {
    const yillar = [...gelir.keys()].filter((k) => k.startsWith(`${ulke} `) && gider.has(k)).sort().reverse();
    const yil = yillar.find((k) => faiz.has(k)) || yillar[0];
    if (!yil) continue;
    SERILER.forEach((k, j) => {
      if (seriler[k].has(yil)) satir[REAL_INDICATORS.findIndex((x) => x.code === k)] = [sade(seriler[k].get(yil)), Number(yil.slice(4))];
    });
  }
  return {
    kaynak: 'World Bank, World Development Indicators and Worldwide Governance Indicators',
    adres: API,
    lisans: 'CC BY 4.0',
    alindi: tarih,
    gostergeler: REAL_INDICATORS.map((x, i) => [x.code, guncel[i]]),
    ulkeler: Object.fromEntries([...satirlar].map(([k, v]) => [KOD[k] || k, [ulkeler.get(k), ...v]]).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
}

// Her ulke kendi satirinda (farklar okunur kalsin)
export function yaz(veri) {
  const { ulkeler, ...ust } = veri;
  const bas = Object.entries(ust).map(([k, v]) => `${JSON.stringify(k)}:${JSON.stringify(v)}`).join(',\n');
  return `{${bas},\n"ulkeler":{\n${Object.entries(ulkeler).map(([k, v]) => `"${k}":${JSON.stringify(v)}`).join(',\n')}\n}}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const deger = (ad) => { const i = args.indexOf(ad); return i < 0 ? null : args.splice(i, 2)[1]; };
  const ham = deger('--ham');
  const cikti = path.resolve(ROOT, deger('--cikti') || 'public/data/ulke-verisi.json');
  if (!ham) { console.error('Ham yanitlarin klasoru gerekli: --ham <klasor>'); process.exit(1); }
  if (args[0] === '--al') await al(ham, args.slice(1));
  else {
    const metin = yaz(uret(ham));
    fs.writeFileSync(cikti, metin);
    console.log(`${cikti}: ${metin.length} bayt`);
  }
}
