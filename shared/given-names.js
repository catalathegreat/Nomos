// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). Uygulamanin kendi verdigi adlar iki dilde okunur (SPEC-v48 A2).
// Kural: kullanicinin yazdigi ad tek kutudur, cevrilmez (SPEC-v3 1). Adi uygulama verdiyse kayda cift yazilir (title ve titleEn; birlik
// turunde name ve nameEn), pick() izleyicinin dilini okur. Yeniden adlandirma titleEn'i bosaltir.
// Eski kayitta ad tek dildedir: kayda dokunulmaz, istemci durumu alirken (public/js/store.js) tamamlar. Yalniz TAM eslesme: ad, ogenin kendi
// ikonunun, tesis turunun ya da cizim aracinin verdigi adin aynisiysa; v49: uygulamanin bolerken ve komutanlik kurarken o ada ekledigi
// numarayla da ("Piyade 2", "1. Tabur (Piyade)", "1. Kolordu Komutanlığı"). Baska hicbir ad (ozel ad, arac modeli) cevrilmez.
import { economyKind, ECONOMY_KINDS } from './economy.js';
import { unitCategory, UNIT_CATEGORIES } from './units.js';
import { ECHELONS } from './schema.js';
import { COMMAND_LEVELS } from './command-base.js';

export const given = (title, titleEn) => ({ title, titleEn });

const LOCALES = { tr: 'tr-TR', en: 'en-GB' };
export function kmText(km, lang) {
  const n = Number(km) || 0;
  return `${n.toLocaleString(LOCALES[lang], { minimumFractionDigits: 0, maximumFractionDigits: n < 10 ? 2 : n < 100 ? 1 : 0 })} km`;
}

// Cizim araclarinin ve "ülke yap"in verdigi adlar
export const DRAWN = Object.freeze({
  area: Object.freeze(given('Yeni alan', 'New area')),
  country: Object.freeze(given('Yeni ülke', 'New country')),
  line: Object.freeze(given('Yeni çizgi', 'New line')),
  arrow: Object.freeze(given('Harekât oku', 'Operation arrow')),
});
export const rangeName = (km) => given(`Menzil ${kmText(km, 'tr')}`, `Range ${kmText(km, 'en')}`);

// Ikon adlari istemcinin ikon listesindedir (public/js/icons.js kaydeder): anahtar -> { tr, en }
let iconNamer = null;
let iconKeys = null; // butun ikonlarin anahtarlari: ogesi silinmis gunluk satirinin adi (oldPair)
export function setIconNamer(fn, keys = null) { iconNamer = typeof fn === 'function' ? fn : null; iconKeys = typeof keys === 'function' ? keys : null; everyName = null; }

// " (kopya)" ve " (copy)" eki; taban ad cift ise ek de cift
const COPY = given(' (kopya)', ' (copy)');
export function copyName(src, max = 200) {
  const tr = src.title || src.titleEn || 'Öğe';
  const en = src.titleEn || src.title || 'Item';
  return given(`${tr}${COPY.title}`.slice(0, max), `${en}${COPY.titleEn}`.slice(0, max));
}

function offered(item) {
  if (item.type === 'line') return [DRAWN.line];
  if (item.type === 'arrow') return [DRAWN.arrow];
  if (item.type === 'polygon') return [DRAWN.area, DRAWN.country];
  if (item.type === 'circle') return [rangeName(item.radiusKm)];
  if (item.type !== 'marker') return [];
  const icon = iconNamer && item.icon ? iconNamer(item.icon.key) : null;
  const kind = item.economy || item.economyView ? economyKind((item.economy || item.economyView).kind) : null;
  return [icon ? given(icon.tr, icon.en) : null, kind ? given(kind.label, kind.labelEn) : null].filter(Boolean);
}

// Tek dilli ad uygulamanin verdigiyse cifti, degilse null
export function givenPair(item, title = item.title) {
  return commandPair(item, title) || seriesPair(title, (base) => offered(item).find((x) => base === x.title || base === x.titleEn) || null);
}

// find: uygulamanin verdigi yalin ad -> cift ya da null. Ad o adin kendisi, " (kopya)" ekli hali ya da bolunen birligin parcasi olabilir
// (shared/units-split.js partPatterns: "{ad} {n}" ve "{n}. Tabur ({ad})")
function seriesPair(title, find) {
  const tails = /(?: \((?:kopya|copy)\))*$/.exec(title)[0];
  if (tails) {
    const own = title.length > tails.length ? seriesPair(title.slice(0, title.length - tails.length), find) : null;
    const n = tails.split(' (').length - 1;
    return own && given(own.title + COPY.title.repeat(n), own.titleEn + COPY.titleEn.repeat(n));
  }
  const hit = title ? find(title) : null;
  if (hit) return given(hit.title, hit.titleEn);
  const part = /^(.*\S)([ ])(\d{1,4}(?:-\d{1,4})*)$/.exec(title);
  const base = part && find(part[1]);
  if (base) return given(`${base.title} ${part[3]}`, `${base.titleEn} ${part[3]}`);
  const unit = /^(\d{1,4})\. (.+?) \((.+)\)$/.exec(title);
  const e = unit && ECHELONS.find((x) => x.key !== 'none' && (unit[2] === x.label || unit[2] === x.labelEn));
  const own = e ? seriesPair(unit[3], find) : null;
  return own && given(`${unit[1]}. ${e.label} (${own.title})`, `${unit[1]}. ${e.labelEn} (${own.titleEn})`);
}

// Komutanlik kurarken onerilen ad (shared/command.js commandNamePair): yalniz ogenin kendi seviyesiyle
const caps = (v, locale) => v.split(' ').map((w) => (w ? w[0].toLocaleUpperCase(locale) + w.slice(1) : w)).join(' ');
function commandPair(item, title) {
  const c = item && item.command;
  const spec = c && c.level !== 'custom' ? COMMAND_LEVELS.find((x) => x.key === c.level) : null;
  if (!spec) return null;
  const [tr, en] = [caps(spec.label, 'tr'), caps(spec.labelEn, 'en')];
  const m = /^(\d{1,4})\. (.+) Komutanlığı$/.exec(title) || /^(.+) Command (\d{1,4})$/.exec(title);
  if (!m || (title.endsWith('Komutanlığı') ? m[2] !== tr : m[1] !== en)) return null;
  const n = title.endsWith('Komutanlığı') ? m[1] : m[2];
  return given(`${n}. ${tr} Komutanlığı`, `${en} Command ${n}`);
}

// Eski kayit noktasi adi: pencerenin onerdigi ad. Ilk surumlerin verdigi ad (docs/SPEC-v17.md oncesi) yazildigi dilde oldugu gibi
// kalir, oteki dilde bugunku karsiligi okunur
export function pointPair(name) {
  const s = String(name || '');
  const n = (re) => (re.exec(s) || [])[1];
  const now = n(/^(?:Kayıt|Save point) (\d{1,6})$/u);
  const [tr, en] = [n(/^Tur (\d{1,6}) sonu$/u), n(/^End of round (\d{1,6})$/u)];
  if (now) return [`Kayıt ${now}`, `Save point ${now}`];
  if (tr) return [s, `Save point ${tr}`];
  if (en) return [`Kayıt ${en}`, s];
  return s === 'Kayıt noktası' || s === 'Save point' ? ['Kayıt noktası', 'Save point'] : null;
}
// Kayit noktasi basliginin gorunen hali; iki adi da olan ya da kullanicinin adlandirdigi aynen doner
export function withPointName(x) {
  if (!x || !!x.name === !!x.nameEn) return x;
  const pair = pointPair(x.name || x.nameEn);
  return pair ? { ...x, name: pair[0], nameEn: pair[1] } : x;
}

// Ogesi artik haritada olmayan gunluk satiri: uygulamanin verebilecegi butun adlar. Ayni ad iki ayri cevirisi varsa cevrilmez
let everyName = null;
function anyName(title) {
  if (!everyName) {
    everyName = new Map();
    const icons = iconNamer && iconKeys ? [...iconKeys()].map((k) => iconNamer(k)).filter((x) => x && x.tr && x.en).map((x) => given(x.tr, x.en)) : [];
    for (const x of [...icons, ...Object.values(DRAWN), ...ECONOMY_KINDS.map((k) => given(k.label, k.labelEn))]) {
      for (const name of [x.title, x.titleEn]) {
        const old = everyName.get(name);
        everyName.set(name, old === undefined || (old && old.title === x.title && old.titleEn === x.titleEn) ? x : null);
      }
    }
  }
  const km = /^(?:Menzil|Range) ([\d.,]+) km$/.exec(title);
  if (km) {
    const en = title.startsWith('Range');
    const n = Number(en ? km[1].replace(/,/g, '') : km[1].replace(/\./g, '').replace(',', '.'));
    const pair = rangeName(n);
    return (en ? pair.titleEn : pair.title) === title ? pair : null;
  }
  return everyName.get(title) || null;
}

// Gunluk satirinin ve geri al etiketinin adi (kayitta iki dilde de ayni yazi durur): [TR, EN] ya da null (oldugu gibi goster).
// action: hamle; item: satirin ogesi bugun haritadaysa gorunen hali; type: birlik turu
export function loggedPair(action, title, { item = null, type = null } = {}) {
  const name = String(title || '');
  const kind = String(action || '').split(':')[0];
  if (!name) return null;
  if (kind === 'snapshot') return pointPair(name);
  if (kind === 'unitType') {
    if (type && type.name === name && type.nameEn === name) return null; // kullanici yazdi
    const own = type ? categoryName(type.category) : null;
    const hit = own ? [own].find((x) => name === x.name || name === x.nameEn)
      : UNIT_CATEGORIES.map((c) => categoryName(c.key)).find((x) => name === x.name || name === x.nameEn);
    return hit ? [hit.name, hit.nameEn] : null;
  }
  if (!['item', 'items', 'unit', 'command', 'intel', 'lastSeen', 'agenda'].includes(kind)) return null;
  if (item && item.title === name && item.titleEn === name) return null; // kullanici uygulamanin adinin aynisini yazdi
  if (item && item.title && item.titleEn && (item.title === name || item.titleEn === name)) return [item.title, item.titleEn];
  const pair = item ? givenPair(item, name) : seriesPair(name, anyName);
  return pair ? [pair.title, pair.titleEn] : null;
}

// "Zırhlı / Tank" -> "Tank", "Hava Savunma Füzesi (SAM)" -> "Hava Savunma Füzesi" (kendiliginden birlik adi, shared/unit-names.js)
export function unitNoun(label) {
  return String(label || '').replace(/\s*\([^)]*\)/g, '').split('/').pop().trim();
}

// Numarali birlik adinin cifti: "Türkiye Topçu 3" -> "Türkiye Artillery 3". Yalniz kendiliginden verildigi bilinen adda (cover ya da autoName)
function numbered(title, head, icon) {
  for (const label of [icon.tr, icon.en]) {
    const front = `${head}${unitNoun(label)} `;
    if (title.startsWith(front) && /^\d+(-\d+)*$/.test(title.slice(front.length))) {
      const n = title.slice(front.length);
      return given(`${head}${unitNoun(icon.tr)} ${n}`, `${head}${unitNoun(icon.en)} ${n}`);
    }
  }
  return null;
}

// Sunucudan gelen ogenin gorunen hali: adi eski ve tek dilliyse ciftiyle yeni nesne, degilse ayni nesne
export function withGivenName(item) {
  const title = item && typeof item.title === 'string' && item.title;
  const old = item && typeof item.titleEn === 'string' && item.titleEn;
  if (!item || !!title === !!old) return item;
  if (!title) return item;
  const icon = item.type === 'marker' && iconNamer && item.icon ? iconNamer(item.icon.key) : null;
  if (icon && item.cover) {
    const own = item.cover.name === icon.tr || item.cover.name === icon.en ? numbered(title, `${item.cover.party} `, icon) : null;
    return own ? { ...item, ...own, cover: { ...item.cover, name: icon.tr, nameEn: icon.en } } : item;
  }
  const pair = (icon && item.autoName ? numbered(title, '', icon) : null) || givenPair(item);
  return pair ? { ...item, ...pair } : item;
}

// Kullanici uygulamanin verdigi adin aynisini yazdiysa o ad onundur: iki dilde de ayni kalsin diye cift olarak yazilir
export function typedName(item, value) {
  return given(value, item && givenPair(item, value) ? value : '');
}

// Degisen yoksa ayni dizi
export const mapSame = (list, fn) => { const out = list.map(fn); return out.some((x, i) => x !== list[i]) ? out : list; };

// ---------------------------------------------------------------- birlik turleri

// Yeni turun adi: kategorinin adi; uzun etiketli kategoride kisa ad (duzeltme U-5)
export function categoryName(key) {
  if (key === 'loitering_munition') return { name: 'Kamikaze İHA', nameEn: 'Kamikaze drone' };
  const cat = unitCategory(key);
  return cat ? { name: cat.label, nameEn: cat.labelEn || cat.label } : null;
}

// Hazir katalogdan eski surumde eklenmis tur tek dilde kayitli. Katalog yalniz sunucuda okunur (server/catalog-names.js); ad katalogdakinin
// birebir aynisiysa gonderilen kopya iki dillidir, kayit degismez
let catalogNamer = null;
export function setCatalogNamer(fn) { catalogNamer = typeof fn === 'function' ? fn : null; }
export function withCatalogName(u) {
  const own = catalogNamer && u && u.catalogId && u.name && !u.nameEn ? catalogNamer(u.catalogId) : null;
  return own && (u.name === own.name || u.name === own.nameEn) ? { ...u, ...own } : u;
}

export function withTypeName(u) {
  const own = u && u.name && !u.nameEn ? categoryName(u.category) : null;
  return own && (u.name === own.name || u.name === own.nameEn) ? { ...u, ...own } : withCatalogName(u);
}

export function typedTypeName(u, name) {
  const own = categoryName(u && u.category);
  return { name, nameEn: own && (name === own.name || name === own.nameEn) ? name : '' };
}
