// Natural Earth ulke adlari (son-kabul D-1): gunluk basliginda ulke kodu yerine ad gorunsun.
// public/data/countries-50m.geojson'dan yalniz code -> { name (EN), nameTr } haritasi tutulur; geometri bellekte kalmaz.
// Sunucu acilista loadCountryNames() cagirir; testler ve dogrudan applyOp cagrilari ilk kullanimda yukler.
// Dosya okunamazsa harita bos kalir ve gunluk eskisi gibi kodu yazar (uygulama acilmaya devam eder).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { isProvinceCode, provinceCountry } from '../shared/admin1.js';

export const COUNTRIES_GEOJSON = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'countries-50m.geojson');

let names = null;

export function loadCountryNames(file = COUNTRIES_GEOJSON) {
  const map = new Map();
  try {
    const geo = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const f of Array.isArray(geo && geo.features) ? geo.features : []) {
      const p = f && f.properties && typeof f.properties === 'object' ? f.properties : {};
      const raw = typeof f.id === 'string' && f.id ? f.id : p.code;
      if (typeof raw !== 'string') continue;
      const code = raw.trim().toUpperCase();
      if (!/^[A-Z0-9-]{2,8}$/.test(code) || map.has(code)) continue;
      const name = typeof p.name === 'string' ? p.name : '';
      const nameTr = typeof p.nameTr === 'string' ? p.nameTr : '';
      if (name || nameTr) map.set(code, { name, nameTr });
    }
  } catch (e) {
    console.warn(`[country-names] ${file} okunamadı / could not be read: ${e && e.message ? e.message : e}`);
  }
  names = map;
  return map.size;
}

// { name, nameTr } ya da null. v19: il kodunda ('TUR-4839') ad "Ankara (Türkiye)" bicimindedir; il dosyasi
// (public/data/admin1/<ULKE>.json) ilk sorulusta okunur, yalniz adlar bellekte kalir.
// v29: owner verilirse ilin parantezindeki ulke odur (ulke kodu ya da hazir { name, nameTr }; '' parantezsiz)
export function countryNameOf(code, owner) {
  if (!names) loadCountryNames();
  const c = String(code || '').toUpperCase();
  if (isProvinceCode(c)) return provinceNameOf(c, owner);
  return names.get(c) || null;
}

export const ADMIN1_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'data', 'admin1');
const provNames = new Map(); // ulke -> Map(il -> { name, nameTr })

export function loadProvinceNames(adm0, dir = ADMIN1_DIR) {
  const map = new Map();
  try {
    const gj = JSON.parse(fs.readFileSync(path.join(dir, `${adm0}.json`), 'utf8'));
    for (const f of Array.isArray(gj && gj.features) ? gj.features : []) {
      const p = f && f.properties && typeof f.properties === 'object' ? f.properties : {};
      if (typeof f.id !== 'string') continue;
      const en = typeof p.nameEn === 'string' && p.nameEn ? p.nameEn : (typeof p.name === 'string' ? p.name : '');
      const tr = typeof p.nameTr === 'string' && p.nameTr ? p.nameTr : en;
      if (en || tr) map.set(f.id, { name: en, nameTr: tr });
    }
  } catch {
    // dosya yok ya da bozuk: gunluk il kodunu yazar
  }
  provNames.set(adm0, map);
  return map.size;
}

function provinceNameOf(code, owner) {
  const adm0 = provinceCountry(code);
  if (!provNames.has(adm0)) loadProvinceNames(adm0);
  const p = provNames.get(adm0).get(code);
  if (!p) return null;
  const c = owner === undefined ? names.get(adm0) : owner && typeof owner === 'object' ? owner : names.get(String(owner)) || null;
  return {
    name: c && c.name ? `${p.name} (${c.name})` : p.name,
    nameTr: c && (c.nameTr || c.name) ? `${p.nameTr} (${c.nameTr || c.name})` : p.nameTr,
  };
}
