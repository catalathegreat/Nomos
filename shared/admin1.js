// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. Il / vilayet (admin-1) ortak kurallari.
// Sunucu (ayar normallestirme, delege suzgeci, gunluk basligi) ve istemci (il katmani) ayni islevleri kullanir.
//
// Il degisikligi ulke degisikligiyle AYNI kayittir (s.countries[kod]); kodu il kodudur: 'TUR-4839' bicimi
// (uc harfli ulke kodu + tire + 1-4 harf/rakam, tools/admin1_data.mjs assignIds). Ulke kodlari tiresizdir, cakismaz.
// Ilin siniri ve baskenti degismez (veri hatti Natural Earth seklini verir): normalizeCountryOverride bu alanlari
// il kodunda atar, country:update acikca reddeder.
//
// settings.admin1 = { ULKE: 'public' | 'admin' }: il sinirlari acik ulkeler. 'public' herkesin haritasinda, 'admin'
// yalniz Kriz Masasinda gorunur; delegenin oturum bilgisine yalniz 'public' olanlar gider (admin1ForViewer).

import { mapSetOf, MAP_SET_MODERN } from './border-base.js';

export const PROVINCE_CODE_RE = /^[A-Z]{3}-[A-Z0-9]{1,4}$/;
export const ADMIN1_MODES = ['public', 'admin'];
export const ADMIN1_MAX = 300;

export function isProvinceCode(code) {
  return typeof code === 'string' && PROVINCE_CODE_RE.test(code);
}

// Ilin ulkesi (dosya adi): 'TUR-4839' -> 'TUR'
export function provinceCountry(code) {
  return isProvinceCode(code) ? code.slice(0, 3) : '';
}

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// Gecersiz anahtar ve deger atilir; anahtarlar sirali (kararli JSON, gunluk farki yalniz gercek degisiklikte)
export function normalizeAdmin1Setting(raw) {
  if (!isObj(raw)) return {};
  const out = {};
  for (const k of Object.keys(raw).map((x) => String(x).trim().toUpperCase()).filter((x) => /^[A-Z]{3}$/.test(x)).sort()) {
    if (Object.keys(out).length >= ADMIN1_MAX) break;
    const v = raw[k] !== undefined ? raw[k] : raw[k.toLowerCase()];
    if (ADMIN1_MODES.includes(v)) out[k] = v;
  }
  return out;
}

// Delege / sunum / taraf gozu: yalniz 'public' ulkeler. Kriz Masasi: hepsi.
export function admin1ForViewer(setting, admin) {
  const s = normalizeAdmin1Setting(setting);
  if (admin) return s;
  const out = {};
  for (const [k, v] of Object.entries(s)) if (v === 'public') out[k] = v;
  return out;
}

// Ayar nesnesinin izleyiciye giden kopyasi: admin1 suzulur, bos kalirsa alan hic gitmez
export function settingsForViewer(settings, admin) {
  if (!isObj(settings) || admin) return settings;
  // SPEC-v41 5.4: ulkeler arasi baglar (ties) burada hic gitmez (guvenli varsayilan): iki ulkeyi de gorene shared/visibility.js withTies ekler
  // SPEC-v42 1.1: suren olaylarin listesi (crises) yalniz Kriz Masasinindir
  // SPEC-v44: anlasmalarin (pacts) izleyici kopyasini shared/visibility.js ekler; yaklasan isler (agenda) yalniz masanindir
  for (const k of ['ties', 'crises', 'pacts', 'agenda']) if (Object.prototype.hasOwnProperty.call(settings, k)) { const { [k]: _drop, ...rest } = settings; settings = rest; } // eslint-disable-line no-unused-vars
  if (!Object.prototype.hasOwnProperty.call(settings, 'admin1')) return settings;
  const out = { ...settings };
  const a = admin1ForViewer(settings.admin1, false);
  if (Object.keys(a).length) out.admin1 = a; else delete out.admin1;
  return out;
}

// Yuklenmesi gereken ulke dosyalari: il sinirlari acik ulkeler + izleyicinin gordugu il degisikliklerinin ulkeleri.
// v29: yeni tabanda acik ulkenin kodu baska dosyada duran taban illeri de (KAZ acikken KAB.json); aktarilan ilin kaydi
// zaten vardir, dosyasi kod oneginden yuklenir.
export function admin1CountriesToLoad(settings, countries) {
  const open = Object.keys(normalizeAdmin1Setting(isObj(settings) ? settings.admin1 : null));
  const set = new Set(open);
  for (const c of open) for (const code of baseExceptionsOf(c, settings)) set.add(provinceCountry(code));
  for (const code of Object.keys(isObj(countries) ? countries : {})) {
    const c = provinceCountry(code);
    if (c) set.add(c);
  }
  return [...set].sort();
}

// Ilin haritada cizilip cizilmeyecegi: sahibinin il sinirlari aciksa her il; kapaliysa yalniz gorunur bir
// degisikligi olan il (boyanmis il, ulkenin il izgarasi kapaliyken de haritada kalir). Gizlenen il hic cizilmez.
// v29: owner ilin bugunku sahibi (verilmezse kod onegi); bare: kayit yalniz sahiplik tasiyor (ad, renk, aciklama yok),
// o zaman il yalniz sahibinin il sinirlari aciksa cizilir (aktarilan il yeni sahibinin il katmaniyla cizilir).
export function provinceShown(code, { open, override, owner = '', bare = false }) {
  if (!isProvinceCode(code)) return false;
  if (override && override.hidden) return false;
  if (open && open.has(owner || provinceCountry(code))) return true;
  return !!override && !bare;
}

// ---------------------------------------------------------------- il sahipligi (docs/SPEC-v29.md 3)
// Ilin "bugunku ulkesi" sirayla: il kaydindaki istege bagli `owner` (ulke kodu ya da kind: 'state' oge kimligi), yoksa
// taban sahibi, o da yoksa il kodunun onegi. Il kodu (TUR-2289) dosyayi, adi ve cizimi bulur; asla degismez.
// Taban sahibi komitenin sinir tabanina baglidir (settings.borderBase): yeni tabanda ('il', ulke = illerinin birlesimi)
// bir kac ilin sahibi kod oneginden farklidir (public/data/admin1/owners.json, asagidaki tablo); eski tabanda
// (alan yok, countries-50m) her il kodunun ulkesinindir, eski davranis aynen kalir.

export const IL_BASE = 'il';

// public/data/admin1/owners.json `provinces` ile birebir (test/v29-il-sahiplik.test.js sinar). null: hicbir ulke (PGA, Spratly)
export const BASE_OWNER_PROVINCES = Object.freeze({
  'CLP-X0': 'FRA', 'CSI-X0': 'AUS', 'ESB-5132': 'CYP', 'GIB-X0': 'GBR', 'KAB-X0': 'KAZ', 'PGA-X0': null,
  'UMI-5171': 'USA', 'UMI-5172': 'USA', 'UMI-5173': 'USA', 'UMI-5174': 'USA', 'UMI-5176': 'USA', 'UMI-5177': 'USA',
  'UMI-5178': 'USA', 'UMI-5179': 'USA', 'USG-X0': 'CUB', 'WSB-5133': 'CYP',
});

// Sahip degeri: uc harfli ulke kodu ya da oge kimligi (shared/schema.js ID_RE; ulke koduyla cakismaz)
export const OWNER_RE = /^(?:[A-Z]{3}|[a-z]+_[a-z0-9]{6,24})$/;

export function isOwnerValue(v) {
  return typeof v === 'string' && OWNER_RE.test(v);
}

export function isItemOwner(v) {
  return isOwnerValue(v) && !/^[A-Z]{3}$/.test(v);
}

// Komite yeni tabanda mi (ulke = illerinin birlesimi). borderBase 'il' veya bir harita seti
// (carthagerome gibi) seciliyse yeni tabandir: il kaydi ve sahiplik gecerlidir.
export function isIlBase(settings) {
  if (!settings || typeof settings !== 'object') return false;
  if (settings.borderBase === IL_BASE) return true;
  return mapSetOf(settings) !== MAP_SET_MODERN;
}

// Ilin taban sahibi ('' : hicbir ulke ya da il kodu degil)
export function baseOwnerOf(code, settings) {
  if (!isProvinceCode(code)) return '';
  if (isIlBase(settings) && Object.prototype.hasOwnProperty.call(BASE_OWNER_PROVINCES, code)) return BASE_OWNER_PROVINCES[code] || '';
  return provinceCountry(code);
}

// Ilin bugunku sahibi. ov: izleyicinin gordugu kayit (Kriz Masasinda taslak uygulanmis, delegede yayinlanmis hali)
export function ownerOf(code, ov, settings) {
  if (!isProvinceCode(code)) return '';
  if (ov && isOwnerValue(ov.owner)) return ov.owner;
  return baseOwnerOf(code, settings);
}

// Taban sahiplik istisnalari: sahibi bu ulke olan, kodu baska ulkenin dosyasinda duran iller (yeni tabanda)
export function baseExceptionsOf(country, settings) {
  if (!isIlBase(settings)) return [];
  return Object.keys(BASE_OWNER_PROVINCES).filter((code) => BASE_OWNER_PROVINCES[code] === country);
}
