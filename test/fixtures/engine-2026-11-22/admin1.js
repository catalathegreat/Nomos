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
  if (!isObj(settings) || admin || !Object.prototype.hasOwnProperty.call(settings, 'admin1')) return settings;
  const out = { ...settings };
  const a = admin1ForViewer(settings.admin1, false);
  if (Object.keys(a).length) out.admin1 = a; else delete out.admin1;
  return out;
}

// Yuklenmesi gereken ulke dosyalari: il sinirlari acik ulkeler + izleyicinin gordugu il degisikliklerinin ulkeleri
export function admin1CountriesToLoad(settings, countries) {
  const set = new Set(Object.keys(normalizeAdmin1Setting(isObj(settings) ? settings.admin1 : null)));
  for (const code of Object.keys(isObj(countries) ? countries : {})) {
    const c = provinceCountry(code);
    if (c) set.add(c);
  }
  return [...set].sort();
}

// Ilin haritada cizilip cizilmeyecegi: ulkesinin il sinirlari aciksa her il; kapaliysa yalniz gorunur bir
// degisikligi olan il (boyanmis il, ulkenin il izgarasi kapaliyken de haritada kalir). Gizlenen il hic cizilmez.
export function provinceShown(code, { open, override }) {
  if (!isProvinceCode(code)) return false;
  if (override && override.hidden) return false;
  if (open && open.has(provinceCountry(code))) return true;
  return !!override;
}
