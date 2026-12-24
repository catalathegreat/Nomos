// Zorby Map: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; hazir birlik katalogu penceresinin saf islevleri
// (SPEC-v20 3). DOM istemez, Node testinde sinanir (test/v20-katalog-cekirdek.test.js). Puanlar soyut 0-100 oyun
// degeridir, katalogda gercek teknik veri yoktur. Kayit bicimi tools/katalog_uret.mjs ciktisidir (public/data/katalog.json).
import { t, pick, getLang } from '/shared/i18n.js';
import { LIMITS } from '/shared/schema.js';

export const YEAR_MIN = 1950;
export const YEAR_MAX = 2026;
export const BLOCS = Object.freeze([
  { key: '', label: 'Hepsi', labelEn: 'All' },
  { key: 'west', label: 'Batı', labelEn: 'West' },
  { key: 'east', label: 'Doğu', labelEn: 'East' },
]);
export const SORTS = Object.freeze([
  { key: 'value', label: 'Değer (yüksekten düşüğe)', labelEn: 'Value (high to low)' },
  { key: 'name', label: 'Ad', labelEn: 'Name' },
  { key: 'year', label: 'Yıl (eskiden yeniye)', labelEn: 'Year (old to new)' },
]);
export const DEFAULT_FILTER = Object.freeze({ category: '', bloc: '', year: null, from: null, to: null, origin: '', q: '', sort: 'value' });

// Turkce harften bagimsiz arama ("t-72" = "T-72", "sokol" = "Sokół"); public/js/countries-capitals.js foldText ile ayni kural
export function foldText(s) {
  return String(s || '')
    .replace(/[İIı]/g, 'i')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/ß/g, 'ss');
}

// Yil kutusu: bos ya da gecersiz -> null; 1950-2026 disi sinira iner; ondalik tam sayiya
export function cleanYear(v) {
  const s = String(v ?? '').trim();
  if (!s) return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return Math.min(YEAR_MAX, Math.max(YEAR_MIN, Math.round(n)));
}

export function normalizeFilter(raw = {}) {
  const f = raw && typeof raw === 'object' ? raw : {};
  const from = cleanYear(f.from);
  const to = cleanYear(f.to);
  return {
    category: typeof f.category === 'string' ? f.category : '',
    bloc: f.bloc === 'west' || f.bloc === 'east' ? f.bloc : '',
    year: cleanYear(f.year),
    // ters yazilan donem araligi duzelir (2000-1980 = 1980-2000)
    from: from !== null && to !== null && from > to ? to : from,
    to: from !== null && to !== null && from > to ? from : to,
    origin: typeof f.origin === 'string' && /^[A-Z]{2}$/.test(f.origin) ? f.origin : '',
    q: typeof f.q === 'string' ? f.q.slice(0, 120) : '',
    sort: SORTS.some((x) => x.key === f.sort) ? f.sort : 'value',
  };
}

const endOf = (rec) => (rec.serviceTo === null || rec.serviceTo === undefined ? Infinity : rec.serviceTo);

// O yil hizmette mi (giris yili dahil, cikis yili dahil; cikis yoksa bugun de hizmette)
export function inServiceIn(rec, year) {
  return rec.serviceFrom <= year && endOf(rec) >= year;
}

// Hizmet suresi donem araligiyla kesisiyor mu (iki uctan biri bos olabilir)
export function overlapsPeriod(rec, from, to) {
  return rec.serviceFrom <= (to ?? Infinity) && endOf(rec) >= (from ?? -Infinity);
}

// Arama: her sozcuk Turkce ya da Ingilizce adda ya da ureten ulkenin iki dildeki adinda gecmeli (SPEC-v49 P-12; origins: katalogun ulke tablosu)
export function matchesQuery(rec, q, origins = null) {
  const words = foldText(q).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const o = (origins && origins[rec.origin]) || {};
  const hay = [rec.name, rec.nameEn, o.name, o.nameEn].map(foldText).join(' ');
  return words.every((w) => hay.includes(w));
}

export function filterRecords(records, raw, origins = null) {
  const f = normalizeFilter(raw);
  return (records || []).filter((r) => (!f.category || r.category === f.category)
    && (!f.bloc || r.bloc === f.bloc)
    && (!f.origin || r.origin === f.origin)
    && (f.year === null || inServiceIn(r, f.year))
    && ((f.from === null && f.to === null) || overlapsPeriod(r, f.from, f.to))
    && matchesQuery(r, f.q, origins));
}

// SPEC-v42 3.3: ikon koyarken onerilen kayitlar: o kategoride, o yil hizmette (oyun tarihi; yoksa en yeni yil), iki bloktan sirayla en
// degerliler. Hicbiri kendiliginden secilmez, secim masanindir. own (SPEC-v49 P-9): tarafin ulkesinin katalogdaki kodlari; onun urettikleri basta
export function offerRecords(records, category, year = null, n = 6, own = []) {
  const y = Math.min(YEAR_MAX, Math.max(YEAR_MIN, year || YEAR_MAX));
  const list = sortRecords(filterRecords(records, { category, year: y }));
  const [west, east] = ['west', 'east'].map((b) => list.filter((r) => r.bloc === b && !own.includes(r.origin)));
  const mixed = west.flatMap((r, i) => [r, east[i]]).filter(Boolean);
  return [...own.flatMap((o) => list.filter((r) => r.origin === o)), ...mixed, ...east.slice(west.length)].slice(0, n);
}

// Ulkenin katalogdaki kodlari: adi (names: { name, nameTr }) ureten ulke tablosundakiyle ayni olan; Rusya'da Sovyet yapimi da kendi envanteridir
export function ownOrigins(names, origins) {
  const want = [names && names.name, names && names.nameTr].filter(Boolean).map(foldText);
  const code = want.length ? Object.keys(origins || {}).find((k) => want.includes(foldText(origins[k].nameEn)) || want.includes(foldText(origins[k].name))) : '';
  return code ? (code === 'RU' ? ['RU', 'SU'] : [code]) : [];
}

export function recordName(rec) {
  return pick(rec, 'name');
}

const collator = () => new Intl.Collator(getLang() === 'en' ? 'en' : 'tr', { numeric: true, sensitivity: 'base' });

// Siralama: deger azalan (esitlikte kategori ici sira, sonra ad); ad (etkin dilde); yil (giris yili artan, esitlikte deger)
export function sortRecords(list, sort = 'value') {
  const c = collator();
  const byName = (a, b) => c.compare(recordName(a), recordName(b));
  const byValue = (a, b) => (b.value - a.value) || (a.rank - b.rank) || byName(a, b);
  const cmp = sort === 'name' ? (a, b) => byName(a, b) || (b.value - a.value)
    : sort === 'year' ? (a, b) => (a.serviceFrom - b.serviceFrom) || byValue(a, b) : byValue;
  return [...(list || [])].sort(cmp);
}

// "1985-günümüz" / "1985-present" ya da "1962-1991". lang verilmezse etkin dil
export function yearsText(rec, lang = getLang()) {
  if (rec.serviceTo === null || rec.serviceTo === undefined) return lang === 'en' ? `${rec.serviceFrom}-present` : `${rec.serviceFrom}-günümüz`;
  return `${rec.serviceFrom}-${rec.serviceTo}`;
}

// Ulke adi uygulamanin ulke adi kaynagindan (katalog dosyasinin origins tablosu, Natural Earth adlari); yoksa kod
export function originName(origins, code, lang = getLang()) {
  const o = origins && origins[code];
  if (!o) return code || '';
  return (lang === 'en' ? o.nameEn || o.name : o.name || o.nameEn) || code;
}

// Ulke secimi: kayitlarda gecen ulkeler, etkin dildeki ada gore
export function originOptions(records, origins) {
  const codes = [...new Set((records || []).map((r) => r.origin))];
  const c = collator();
  return codes.map((code) => ({ code, name: originName(origins, code) })).sort((a, b) => c.compare(a.name, b.name));
}

// Komitedeki katalog bagli turler: catalogId -> ilk tur kimligi
export function addedMap(unitTypes) {
  const out = new Map();
  for (const u of unitTypes || []) if (u && typeof u.catalogId === 'string' && !out.has(u.catalogId)) out.set(u.catalogId, u.id);
  return out;
}

// Turun notu: iki dilli kisa tanim ve "Hazir katalog: <yillar>, <ulke>" (iki dilde). Notlar siniri 2000 karakter
export function catalogNotes(rec, origins) {
  const lines = [rec.desc, rec.descEn].filter((x) => typeof x === 'string' && x.trim());
  lines.push(`Hazır katalog: ${yearsText(rec, 'tr')}, ${originName(origins, rec.origin, 'tr')}`
    + ` / Ready catalog: ${yearsText(rec, 'en')}, ${originName(origins, rec.origin, 'en')}`);
  return lines.join('\n').slice(0, LIMITS.notes);
}

// Katalog kaydi -> unitType:create girdisi (sifirdan olusturulan turle ayni alanlar + catalogId). Ad iki dilde (SPEC-v48 A2).
// SPEC-v22: ucak gemisi kaydinda airWingMax (gemi basina en cok hava araci) varsa tasinir; yoksa girdi eskisiyle ayni
export function unitTypeFromRecord(rec, origins) {
  const wing = rec.category === 'carrier' && typeof rec.airWingMax === 'number' && Number.isFinite(rec.airWingMax) ? { airWingMax: rec.airWingMax } : {};
  return {
    name: String(rec.name || rec.nameEn || rec.id).slice(0, LIMITS.name),
    ...(rec.nameEn && rec.name && rec.nameEn !== rec.name ? { nameEn: String(rec.nameEn).slice(0, LIMITS.name) } : {}),
    category: rec.category,
    scores: { ...rec.scores },
    multiplier: rec.multiplier,
    rangeKm: rec.rangeKm,
    targets: null,
    notes: catalogNotes(rec, origins),
    catalogId: rec.id,
    ...wing,
  };
}

// Secilenlerden eklenecekler: komitede ayni catalogId'li tur varsa atlanir, "yine de ekle" denenler (force) eklenir
export function addPlan(selected, unitTypes, force = new Set()) {
  const added = addedMap(unitTypes);
  const toAdd = [];
  const skipped = [];
  for (const rec of selected || []) (added.has(rec.id) && !force.has(rec.id) ? skipped : toAdd).push(rec);
  return { toAdd, skipped };
}

// Komite tavani (LIMITS.unitTypes): asilacaksa iki dilli uyari metni, yoksa ''
export function capWarning(existing, adding, max = LIMITS.unitTypes) {
  if (existing + adding <= max) return '';
  const room = Math.max(0, max - existing);
  if (room === 0) return t('Komitede yer kalmadı ({max} tür). Kullanılmayan türleri silin.', 'The committee is full ({max} unit types). Delete unused types.', { max });
  return t('Komitede en çok {max} birlik türü olabilir: {room} türlük yer var, {n} tür seçildi. Seçimi azaltın ya da kullanılmayan türleri silin.',
    'A committee can hold at most {max} unit types: there is room for {room}, {n} were selected. Select fewer or delete unused types.',
    { max, room, n: adding });
}

export function addLabel(n) {
  return t('Seçilenleri ekle ({n})', 'Add selected ({n})', { n });
}

// Pencerenin birincil dugmesi. Tek secimde komitede olan kayit ("yine de ekle" denmemisse) eklenmez, var olan tur
// kullanilir; dugme bunu soyler
export function primaryLabel(single, selectedRecs, unitTypes, force = new Set()) {
  if (!single) return addLabel((selectedRecs || []).length);
  if (single === 'pick') return t('Bu türü seç', 'Pick this type');
  const rec = (selectedRecs || [])[0];
  if (rec && addedMap(unitTypes).has(rec.id) && !force.has(rec.id)) return t('Komitedeki türü kullan', 'Use the committee type');
  return t('Türü ekle ve kullan', 'Add and use the type');
}

// Secim durumu: kutu ya da radyo degisti. Tek secimde (radyo) kume en cok bir kayit tutar, oteki satirlarin
// "yine de ekle" isareti kalkar; kutu kaldirilinca o kaydin "yine de ekle" isareti de kalkar. Doner: yeniden
// cizilecek satirlarin kimlikleri
export function selectRecord(selected, force, id, checked, single) {
  const touched = new Set([id]);
  if (single) {
    for (const x of [...selected, ...force]) if (x !== id) touched.add(x);
    selected.clear();
    for (const x of [...force]) if (x !== id) force.delete(x);
  }
  if (checked) selected.add(id);
  else { selected.delete(id); force.delete(id); }
  return touched;
}

// "Yine de ekle": kayit secilir ve yeniden eklenecek diye isaretlenir. Tek secimde onceki secim ve isaret kalkar
export function addAgain(selected, force, id, single) {
  const touched = new Set([id]);
  if (single) {
    for (const x of [...selected, ...force]) if (x !== id) touched.add(x);
    selected.clear();
    force.clear();
  }
  force.add(id);
  selected.add(id);
  return touched;
}

// Sira kategori icidir: kategori suzulmemisken kategori adiyla ("Tank #1"), suzulmusken "#1"
export function rankText(rec, category, catLabel) {
  return category ? `#${rec.rank}` : `${catLabel(rec.category)} #${rec.rank}`;
}
