// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 C: komite kronolojisinin saf HTML ureticisi. Ag, disk ve saat
// yok (zaman disaridan gelir). Masa oyununun kurgusal bulten, tur ve catisma kayitlarini tek bir HTML dosyasina dizer.
// Kurallar (SPEC-v17 bolum 5, K-15, U-14, U-16):
// - Her kullanici dizesi tek islevden gecer: escHtml (kacis + denetim karakteri temizligi + yarim vekil birimi).
// - Kullanici metni dir="auto" ve unicode-bidi: isolate tasiyan bir ogenin icindedir.
// - Ciktida betik, olay ozniteligi, dis kaynak ve dis adres yok; dosya ici CSP: CHRONICLE_CSP.
// - Oyun tarihi shared/schema.js formatGameDate ile basilir (K-8). Gorunurluk adi "Sadece Kriz Masası".
// - Gorsel alt metni "Bülten görseli 2/3: dosya adı"; bulten metni tekrar edilmez (K-15).
import { formatGameDate } from '../shared/schema.js';

export const CHRONICLE_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
// Yanit basligi: dosya uygulamanin kokeninde acilsa bile betik calismaz (gorsel ucuyla ayni yaklasim)
export const CHRONICLE_RESPONSE_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";
// Istemci bu isaretle dosyanin tam indigini anlar (yarim dosya "tamam" diye kaydedilmez)
export const CHRONICLE_END = '</html>';

// Iki dilli etiket sozlugu. {n}, {t}, {i}, {name}, {mb} yer tutuculari fill() ile doldurulur.
export const LABELS = {
  tr: {
    locale: 'tr-TR',
    subtitle: 'Komite kronolojisi',
    titleWord: 'kronoloji',
    untitled: 'Adsız komite',
    archiveTag: 'Kriz Masası arşivi: gizli içerik var',
    archiveWarn: 'Bu dosya Sadece Kriz Masasına ya da seçili taraflara açık bültenleri, anlaşmaları ve olayları, kayıt noktası adlarını ve çatışma sonuçlarını içerir. Delegelere dağıtmayın.',
    publicNote: 'Yalnız herkese açık olanlar. Bu dosyada bütün delegelerin görebildiği bültenler var. Sadece Kriz Masasına ya da seçili taraflara açık bültenler, kayıt noktaları ve çatışma kayıtları bu dosyada yok.',
    skip: 'Zaman çizgisine geç',
    prepared: 'Hazırlanma',
    gameDateNow: 'Bugünkü oyun tarihi',
    nBulletins: 'Bülten: {n}',
    nEvents: 'Anlaşma, sınır ve siyaset: {n}',
    publicEvents: 'Herkese açık anlaşmalar, sınır değişiklikleri ve seçimler de var.',
    evLand: 'Sınırlar değişti',
    evPactEnd: 'Sona erdi',
    evPolitics: 'Siyaset',
    evCrisis: 'Olay',
    pactUntil: 'Bitiş',
    nRounds: 'Kayıt noktası: {n}',
    nBattles: 'Uygulanmış çatışma: {n}',
    contents: 'İçindekiler',
    pinnedList: 'Sabit bültenler',
    unknownTime: 'Zamanı bilinmiyor',
    bulletin: 'Bülten',
    pinned: 'Sabit bülten',
    updated: 'Güncellendi {t}',
    visibility: 'Görünürlük',
    visPublic: 'Herkese açık',
    visAdmin: 'Sadece Kriz Masası',
    visCustom: 'Seçili taraflar',
    deletedIds: '{n} silinmiş kimlik',
    place: 'Konum',
    linkedItem: 'Bağlı öğe',
    linkedGone: 'Bağlı öğe artık yok',
    untitledItem: 'adsız öğe',
    imageAlt: 'Bülten görseli {i}/{n}: {name}',
    unnamedFile: 'adsız dosya',
    noteMissing: 'Görsel bu dosyaya konmadı: dosya sunucuda yok.',
    noteTooBig: 'Görsel bu dosyaya konmadı: dosya çok büyük ve küçük görünümü yok.',
    noteDirty: 'Görsel bu dosyaya konmadı: konum ve cihaz bilgisi temizlenemedi.',
    noteType: 'Görsel bu dosyaya konmadı: bu tür (WebP, GIF) temizlenemiyor.',
    noteCap: 'Görsel bu dosyaya konmadı: dosya boyutu tavanı ({mb} MB) doldu.',
    mediaOff: 'Bu bültende {n} görsel var; dosyaya eklenmedi.',
    round: 'Kayıt noktası alındı',
    roundAuto: 'Geri yükleme öncesi otomatik kayıt',
    gameDate: 'Oyun tarihi',
    itemCount: 'Öğe sayısı',
    battle: 'Çatışma',
    strike: 'Uzaktan vuruş',
    outcome: 'Sonuç',
    civilians: 'Tahmini sivil kayıp',
    tallyTitle: 'Bilanço',
    tallyCaption: 'Uygulanmış çatışmaların taraf başına kurgusal kayıpları',
    colSide: 'Taraf',
    colPersonnel: 'Kayıp',
    colKilled: 'Ölü',
    colWounded: 'Yaralı',
    colCaptured: 'Esir',
    colVehicles: 'Araç kaybı',
    colDamaged: 'Onarıma giden',
    colCivilians: 'Tahmini sivil kayıp',
    total: 'Toplam',
    joint: '{name} (ortak)',
    unknownSide: '(tarafı belirsiz)',
    deletedSide: '{name} (silinmiş)',
    deletedSideNoName: '(silinmiş taraf)',
    tallyNone: 'Uygulanmış çatışma yok.',
    losses: 'Kayıp',
    lostPeople: '{n} asker',
    lostVehicles: '{n} araç',
    tallyCrew: 'Kaybın {n} kişisi yok olan araç, uçak ve gemilerin mürettebatı.',
    tallyAirWing: 'Araç kaybına uçak gemisi hava gruplarından düşürülen ya da batan gemiyle giden {n} hava aracı dahildir. Hava grubu seçilmemiş gemilerin soyut hava grubu kalıcı olmadığından sayılmaz.',
    battlesCap: 'Kayıtta en son {n} çatışma raporu tutulur; daha eskileri bu dosyada yok.',
    battlesKept: 'Kayıtta en son {n} çatışma raporu ayrıntısıyla tutulur; daha eski {k} çatışmanın yalnız tarihi, tarafları ve toplam kaybı vardır.',
    emptyAll: 'Henüz kayıt yok: bu komitede bülten, kayıt noktası ya da çatışma sonucu yok.',
    emptyPublic: 'Henüz herkese açık bülten yok.',
    foot: 'Zorby Map ile üretildi. Kurgusal Model BM kriz komitesi.',
    filePublic: 'kronoloji-herkese-acik',
    fileArchive: 'kronoloji-kriz-masasi-arsivi-gizli-icerik-var',
  },
  en: {
    locale: 'en-GB',
    subtitle: 'Committee chronicle',
    titleWord: 'chronicle',
    untitled: 'Untitled committee',
    archiveTag: 'Crisis Staff archive: contains hidden content',
    archiveWarn: 'This file contains bulletins, agreements and events open only to the Crisis Staff or to selected parties, save point names and battle results. Do not give it to delegates.',
    publicNote: 'Public content only. This file holds the bulletins every delegate can see. Bulletins open only to the Crisis Staff or to selected parties, save points and battle records are not in this file.',
    skip: 'Skip to the timeline',
    prepared: 'Prepared',
    gameDateNow: "Today's game date",
    nBulletins: 'Bulletins: {n}',
    nEvents: 'Agreements, borders and politics: {n}',
    publicEvents: 'Public agreements, border changes and elections are included too.',
    evLand: 'Borders changed',
    evPactEnd: 'Ended',
    evPolitics: 'Politics',
    evCrisis: 'Event',
    pactUntil: 'Ends',
    nRounds: 'Save points: {n}',
    nBattles: 'Applied battles: {n}',
    contents: 'Contents',
    pinnedList: 'Pinned bulletins',
    unknownTime: 'Time unknown',
    bulletin: 'Bulletin',
    pinned: 'Pinned bulletin',
    updated: 'Updated {t}',
    visibility: 'Visibility',
    visPublic: 'Public',
    visAdmin: 'Crisis Staff only',
    visCustom: 'Selected parties',
    deletedIds: '{n} deleted IDs',
    place: 'Location',
    linkedItem: 'Linked item',
    linkedGone: 'The linked item no longer exists',
    untitledItem: 'untitled item',
    imageAlt: 'Bulletin image {i}/{n}: {name}',
    unnamedFile: 'unnamed file',
    noteMissing: 'Image not included in this file: the file is not on the server.',
    noteTooBig: 'Image not included in this file: the file is too large and has no small version.',
    noteDirty: 'Image not included in this file: location and device data could not be removed.',
    noteType: 'Image not included in this file: this type (WebP, GIF) cannot be cleaned.',
    noteCap: 'Image not included in this file: the file size limit ({mb} MB) was reached.',
    mediaOff: 'This bulletin has {n} image(s); they were not added to the file.',
    round: 'Save point taken',
    roundAuto: 'Automatic save before a restore',
    gameDate: 'Game date',
    itemCount: 'Items',
    battle: 'Battle',
    strike: 'Ranged strike',
    outcome: 'Outcome',
    civilians: 'Estimated civilian casualties',
    tallyTitle: 'Casualty tally',
    tallyCaption: 'Fictional losses per party in applied battles',
    colSide: 'Party',
    colPersonnel: 'Casualties',
    colKilled: 'Killed',
    colWounded: 'Wounded',
    colCaptured: 'Captured',
    colVehicles: 'Vehicles lost',
    colDamaged: 'Sent for repair',
    colCivilians: 'Estimated civilian casualties',
    total: 'Total',
    joint: '{name} (joint)',
    unknownSide: '(no party)',
    deletedSide: '{name} (deleted)',
    deletedSideNoName: '(deleted party)',
    tallyNone: 'No applied battles.',
    losses: 'Losses',
    lostPeople: 'personnel {n}',
    lostVehicles: 'vehicles {n}',
    tallyCrew: 'Casualties include {n} crew of lost vehicles, aircraft and ships.',
    tallyAirWing: 'Vehicles lost include {n} aircraft from carrier air wings, shot down or lost with their ship. The abstract air wing of a carrier without a chosen air wing is not permanent and is not counted.',
    battlesCap: 'Only the latest {n} battle reports are kept; older ones are not in this file.',
    battlesKept: 'Only the latest {n} battle reports are kept in full; for {k} older battles only the date, the parties and the total losses remain.',
    emptyAll: 'Nothing recorded yet: this committee has no bulletins, save points or battle results.',
    emptyPublic: 'No public bulletins yet.',
    foot: 'Made with Zorby Map. A fictional Model UN crisis committee.',
    filePublic: 'chronicle-public',
    fileArchive: 'chronicle-crisis-staff-archive-hidden-content',
  },
};

export const MEDIA_NOTE_KEYS = { missing: 'noteMissing', tooBig: 'noteTooBig', dirty: 'noteDirty', type: 'noteType', cap: 'noteCap' };

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
export const labelsFor = (lang) => (lang === 'en' ? LABELS.en : LABELS.tr);
export function fill(s, vars = {}) {
  return String(s).replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
}

// ---------------------------------------------------------------- kacis

// HTML'de gecersiz denetim karakterleri (sekme, satir sonu ve satir basi kalir)
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g;
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escHtml(v) {
  let s = v === null || v === undefined ? '' : String(v);
  if (typeof s.toWellFormed === 'function') s = s.toWellFormed();
  return s.replace(CONTROL_RE, '').replace(/[&<>"']/g, (c) => ESC[c]);
}

// Oznitelikte kullanilacak kimlik: yalniz guvenli karakterler, aksi halde sira numarasi
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,40}$/;
export function safeId(id, prefix, index) {
  return SAFE_ID_RE.test(String(id)) ? `${prefix}-${id}` : `${prefix}-n${Number(index) || 0}`;
}

// Kullanici metni: yon izolasyonlu tek kutu
export const userText = (s, tag = 'span', cls = '') => `<${tag}${cls ? ` class="${cls}"` : ''} dir="auto">${escHtml(s)}</${tag}>`;

// ---------------------------------------------------------------- zaman

// Date'in tasiyabildigi en buyuk an 8.64e15 ms; otesi (elle degistirilmis dosya) "zamani bilinmiyor" (v17 duzeltme R4-4)
const MAX_TIME = 8.64e15;
const validTime = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= MAX_TIME ? v : null);

// tz: gecerli IANA adi ya da undefined (sunucu saati). Gecersiz ya da cok uzun ad undefined olur (400 donmez).
const TZ_RE = /^[A-Za-z0-9_+\-/]{1,64}$/;
export function cleanTimeZone(tz) {
  if (typeof tz !== 'string' || !TZ_RE.test(tz)) return undefined;
  try {
    new Intl.DateTimeFormat('en', { timeZone: tz }).format(0);
    return tz;
  } catch {
    return undefined;
  }
}

function parts(at, tz) {
  const fmt = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const out = {};
  for (const p of fmt.formatToParts(new Date(at))) out[p.type] = p.value;
  return out;
}

// Takvim gunu anahtari "YYYY-MM-DD" (secilen dilimde); zamani bilinmeyen kayit ''
export function dayKey(at, tz) {
  const t = validTime(at);
  if (t === null) return '';
  const p = parts(t, tz);
  return `${p.year}-${p.month}-${p.day}`;
}

export function fmtClock(at, tz) {
  const p = parts(at, tz);
  return `${p.hour}:${p.minute}`;
}

export function fmtStamp(at, tz) {
  const p = parts(at, tz);
  return `${p.year}${p.month}${p.day}-${p.hour}${p.minute}`;
}

function fmtDay(key, L) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(2000, m - 1, d, 12));
  dt.setUTCFullYear(y);
  return new Intl.DateTimeFormat(L.locale, { timeZone: 'UTC', weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' }).format(dt);
}

function fmtDateTime(at, tz, L) {
  return new Intl.DateTimeFormat(L.locale, { timeZone: tz, year: 'numeric', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .format(new Date(at));
}

const iso = (at) => new Date(at).toISOString();
const timeTag = (at, tz) => `<time datetime="${iso(at)}">${escHtml(fmtClock(at, tz))}</time>`;

// ---------------------------------------------------------------- zaman cizgisi

const KIND_RANK = { round: 0, battle: 1, event: 2, bulletin: 3 };

// Girdiler: bulletins [{ createdAt }], rounds [{ createdAt }], battles [{ at }]. Doner: [{ kind, at, data }]
// Sira: zamani bilinmeyenler en basta (kendi sirasinda), sonra gercek zamana gore eskiden yeniye; esitlikte tur,
// catisma, bulten (tur sonu penceresi turu kaydedip ozeti ayni saniyede bultene koyar: tur isareti once gelsin).
export function buildTimeline({ bulletins = [], rounds = [], battles = [], events = [] } = {}) {
  const list = [];
  let i = 0;
  for (const r of rounds) list.push({ kind: 'round', at: validTime(r && r.createdAt), data: r, i: i++ });
  for (const b of battles) list.push({ kind: 'battle', at: validTime(b && b.at), data: b, i: i++ });
  for (const e of events) list.push({ kind: 'event', at: validTime(e && e.at), data: e, i: i++ });
  for (const b of bulletins) list.push({ kind: 'bulletin', at: validTime(b && b.createdAt), data: b, i: i++ });
  list.sort((a, b) => {
    if ((a.at === null) !== (b.at === null)) return a.at === null ? -1 : 1;
    if (a.at !== null && a.at !== b.at) return a.at - b.at;
    return (KIND_RANK[a.kind] - KIND_RANK[b.kind]) || (a.i - b.i);
  });
  return list.map(({ kind, at, data }) => ({ kind, at, data }));
}

// Doner: [{ key, entries }] sirayi koruyarak; key '' zamani bilinmeyen grup
export function groupByDay(entries, tz) {
  const out = [];
  for (const e of entries) {
    const key = e.at === null ? '' : dayKey(e.at, tz);
    const last = out[out.length - 1];
    if (last && last.key === key) last.entries.push(e);
    else out.push({ key, entries: [e] });
  }
  return out;
}

// ---------------------------------------------------------------- dosya adi

function asciiSlug(s) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
  return String(s || '').replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'zorby-map';
}

export function chronicleFileName({ name, scope, lang, at, tz }) {
  const L = labelsFor(lang);
  return `${asciiSlug(name)}-${scope === 'all' ? L.fileArchive : L.filePublic}-${fmtStamp(at, tz)}.html`;
}

// ---------------------------------------------------------------- gomulu stil

const CSS = `
:root{color-scheme:light}
*{box-sizing:border-box}
html{background:#fff}
body{margin:0 auto;max-width:46rem;padding:24px 16px 48px;background:#fff;color:#1a1a1a;font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,"Noto Sans",Arial,sans-serif;overflow-wrap:anywhere}
[dir=auto]{unicode-bidi:isolate}
a{color:#1d4ed8}
a:focus-visible{outline:3px solid #1d4ed8;outline-offset:2px}
.skip{position:absolute;left:-9999px;top:8px;background:#fff;padding:8px 12px;border:2px solid #1a1a1a}
.skip:focus{left:16px}
h1{font-size:1.7rem;line-height:1.2;margin:.2em 0}
h2{font-size:1.25rem;margin:1.6em 0 .6em;padding-bottom:.2em;border-bottom:1px solid #c8c8c8}
h3{font-size:1rem;margin:0 0 .4em;font-weight:600}
.sub{margin:0;color:#4a4a4a}
.meta{margin:.4em 0 1em;color:#4a4a4a;font-size:.92rem}
.warn{border:3px solid #1a1a1a;padding:10px 12px;font-weight:700;margin:0 0 16px}
.note{border:1px solid #8a8a8a;padding:10px 12px;margin:12px 0}
.day-warn{font-size:.85rem;font-weight:700;margin:-.3em 0 .8em}
nav ul{padding-left:1.2em;margin:.3em 0}
nav h2{font-size:1.05rem}
article{border:1px solid #c8c8c8;border-radius:6px;padding:12px 14px;margin:0 0 12px;break-inside:avoid}
article.round,article.battle,article.event{background:#f4f4f4}
.badge{display:inline-block;border:1px solid #6a6a6a;border-radius:4px;padding:0 6px;margin-left:2px;font-size:.8rem;font-weight:500}
.text{white-space:pre-wrap;margin:.2em 0}
.line{margin:.3em 0;font-size:.92rem;color:#333}
figure{margin:10px 0}
figure img{display:block;max-width:100%;height:auto;border:1px solid #c8c8c8}
figcaption{font-size:.85rem;color:#4a4a4a}
img.zm-o2,img.zm-o3,img.zm-o4,img.zm-o5,img.zm-o6,img.zm-o7,img.zm-o8{image-orientation:from-image}
.nomedia{font-size:.88rem;font-style:italic;color:#333;margin:.4em 0}
.empty{font-style:italic}
.table-wrap{overflow-x:auto}
table{border-collapse:collapse;font-size:.9rem;min-width:100%}
caption{text-align:left;font-size:.9rem;color:#4a4a4a;margin-bottom:6px}
th,td{border:1px solid #b0b0b0;padding:4px 8px;text-align:right}
th[scope=row],thead th:first-child{text-align:left}
tfoot th,tfoot td{font-weight:700}
footer{margin-top:32px;font-size:.85rem;color:#4a4a4a}
@media print{
@page{margin:15mm}
body{max-width:none;padding:0}
h2{break-after:avoid}
article,figure{break-inside:avoid}
article.round,article.battle,article.event{background:none}
figure img{max-height:9cm;width:auto}
a{color:inherit;text-decoration:none}
.skip{display:none}
}
`.trim();

// ---------------------------------------------------------------- parcalar

// meta: { name, gameDate, now, tz, tzLabel, scope, lang, counts: { bulletins, rounds, battles }, days: [key], pinned: [{ id, text }] }
export function renderHead(meta) {
  const L = labelsFor(meta.lang);
  const archive = meta.scope === 'all';
  const name = meta.name || L.untitled;
  const title = `${archive ? `[${L.archiveTag}] ` : ''}${name}: ${L.titleWord}`;
  const out = [];
  out.push('<!doctype html>');
  out.push(`<html lang="${meta.lang === 'en' ? 'en' : 'tr'}">`);
  out.push('<head>');
  out.push('<meta charset="utf-8">');
  out.push(`<meta http-equiv="Content-Security-Policy" content="${CHRONICLE_CSP}">`);
  out.push('<meta name="referrer" content="no-referrer">');
  out.push('<meta name="robots" content="noindex">');
  out.push('<meta name="color-scheme" content="light">');
  out.push('<meta name="viewport" content="width=device-width, initial-scale=1">');
  out.push(`<title>${escHtml(title)}</title>`);
  out.push(`<style>${CSS}</style>`);
  out.push('</head>');
  out.push('<body>');
  if (archive) out.push(`<p class="warn" role="note">${escHtml(L.archiveTag)}</p>`);
  out.push(`<a class="skip" href="#timeline">${escHtml(L.skip)}</a>`);
  out.push('<header>');
  out.push(`<h1>${userText(name)}</h1>`);
  out.push(`<p class="sub">${escHtml(L.subtitle)}</p>`);
  const metaBits = [`${escHtml(L.prepared)}: <time datetime="${iso(meta.now)}">${escHtml(fmtDateTime(meta.now, meta.tz, L))}</time>${meta.tzLabel ? ` (${escHtml(meta.tzLabel)})` : ''}`];
  const gd = formatGameDate(meta.gameDate);
  if (gd) metaBits.push(`${escHtml(L.gameDateNow)}: ${escHtml(gd)}`);
  const c = meta.counts || {};
  metaBits.push(escHtml(fill(L.nBulletins, { n: c.bulletins || 0 })));
  if (c.events) metaBits.push(escHtml(fill(L.nEvents, { n: c.events })));
  if (archive) {
    metaBits.push(escHtml(fill(L.nRounds, { n: c.rounds || 0 })));
    metaBits.push(escHtml(fill(L.nBattles, { n: c.battles || 0 })));
  }
  out.push(`<p class="meta">${metaBits.join(' · ')}</p>`);
  out.push(archive
    ? `<aside class="note" role="note"><strong>${escHtml(L.archiveTag)}.</strong> ${escHtml(L.archiveWarn)}</aside>`
    : `<aside class="note" role="note">${escHtml(L.publicNote)}${c.events ? ` ${escHtml(L.publicEvents)}` : ''}</aside>`);
  const days = Array.isArray(meta.days) ? meta.days : [];
  const pinned = Array.isArray(meta.pinned) ? meta.pinned : [];
  if (days.length || pinned.length || archive) {
    out.push(`<nav aria-label="${escHtml(L.contents)}">`);
    out.push(`<h2>${escHtml(L.contents)}</h2>`);
    out.push('<ul>');
    for (const key of days) {
      out.push(key
        ? `<li><a href="#d-${key}"><time datetime="${key}">${escHtml(fmtDay(key, L))}</time></a></li>`
        : `<li><a href="#d-unknown">${escHtml(L.unknownTime)}</a></li>`);
    }
    if (archive) out.push(`<li><a href="#bilanco">${escHtml(L.tallyTitle)}</a></li>`);
    out.push('</ul>');
    if (pinned.length) {
      out.push(`<h3>${escHtml(L.pinnedList)}</h3>`);
      out.push('<ul>');
      pinned.forEach((p, i) => {
        const short = String(p.text || '').slice(0, 80);
        out.push(`<li><a href="#${safeId(p.id, 'b', i)}">${userText(short || L.bulletin)}</a></li>`);
      });
      out.push('</ul>');
    }
    out.push('</nav>');
  }
  out.push('</header>');
  out.push('<main id="timeline" tabindex="-1">');
  return out.join('\n') + '\n';
}

export function renderEmpty(scope, lang) {
  const L = labelsFor(lang);
  return `<p class="empty">${escHtml(scope === 'all' ? L.emptyAll : L.emptyPublic)}</p>\n`;
}

export function renderDayOpen(key, { lang, scope } = {}) {
  const L = labelsFor(lang);
  const id = key ? `d-${key}` : 'd-unknown';
  const head = key ? `<time datetime="${key}">${escHtml(fmtDay(key, L))}</time>` : escHtml(L.unknownTime);
  const warn = scope === 'all' ? `\n<p class="day-warn">${escHtml(L.archiveTag)}</p>` : '';
  return `<section id="${id}">\n<h2>${head}</h2>${warn}\n`;
}

export const renderDayClose = () => '</section>\n';

// vis: null (herkese acik kip: rozet yok) ya da { mode, names: [], deleted }
function visBadge(vis, L) {
  if (!vis) return '';
  let text;
  if (vis.mode === 'public') text = escHtml(L.visPublic);
  else if (vis.mode === 'custom') {
    const names = (vis.names || []).map((n) => userText(n)).join(', ');
    const del = vis.deleted ? escHtml(fill(L.deletedIds, { n: vis.deleted })) : '';
    text = `${escHtml(L.visCustom)}${names || del ? ': ' : ''}${[names, del].filter(Boolean).join(', ')}`;
  } else text = escHtml(L.visAdmin);
  return ` <span class="badge">${escHtml(L.visibility)}: ${text}</span>`;
}

// b: { id, text, createdAt, updatedAt, pinned, vis, place: { lat, lng } | null, link: null | { title } | { gone: true } }
export function renderBulletinStart(b, { lang, tz, index = 0 } = {}) {
  const L = labelsFor(lang);
  const id = safeId(b.id, 'b', index);
  const at = validTime(b.createdAt);
  const bits = [];
  if (at !== null) bits.push(timeTag(at, tz));
  bits.push(escHtml(b.source ? (lang === 'en' ? b.source.headEn : b.source.head) : L.bulletin)); // SPEC-v44 2.3
  let badges = '';
  if (b.pinned) badges += ` <span class="badge">${escHtml(L.pinned)}</span>`;
  const up = validTime(b.updatedAt);
  if (up !== null && at !== null && up > at) {
    badges += ` <span class="badge">${fill(escHtml(L.updated), { t: `<time datetime="${iso(up)}">${escHtml(fmtClock(up, tz))}</time>` })}</span>`;
  }
  badges += visBadge(b.vis, L);
  const out = [`<article class="bulletin" id="${id}">`, `<h3>${bits.join(' ')}${badges}</h3>`];
  if (typeof b.text === 'string' && b.text) out.push(userText(b.text, 'div', 'text'));
  if (b.place && Number.isFinite(b.place.lat) && Number.isFinite(b.place.lng)) {
    out.push(`<p class="line">${escHtml(L.place)}: ${escHtml(`${b.place.lat.toFixed(4)}, ${b.place.lng.toFixed(4)}`)}</p>`);
  }
  if (b.link && b.link.gone) out.push(`<p class="line">${escHtml(L.linkedGone)}</p>`);
  else if (b.link) out.push(`<p class="line">${escHtml(L.linkedItem)}: ${userText(b.link.title || L.untitledItem)}</p>`);
  return out.join('\n') + '\n';
}

export const renderBulletinEnd = () => '</article>\n';

// Gomulu gorsel. mime: dort sabit turden biri (diskteki baytlardan); b64: base64 metni; orient: Exif yonu (0-8)
const DATA_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);
export function orientClass(orient) {
  const n = Number(orient);
  return Number.isInteger(n) && n >= 2 && n <= 8 ? `zm-o${n}` : '';
}
export function renderFigure({ mime, b64, orient = 0, index, count, name }, { lang } = {}) {
  const L = labelsFor(lang);
  if (!DATA_MIMES.has(mime) || typeof b64 !== 'string' || !/^[A-Za-z0-9+/=]*$/.test(b64)) return renderMediaNote('missing', { lang });
  const file = name || L.unnamedFile;
  const alt = fill(L.imageAlt, { i: index, n: count, name: file });
  const cls = orientClass(orient);
  return `<figure><img src="data:${mime};base64,${b64}" alt="${escHtml(alt)}"${cls ? ` class="${cls}"` : ''} loading="lazy"><figcaption>${userText(file)}</figcaption></figure>\n`;
}

// reason: missing | tooBig | dirty | type | cap. type notu iki dillidir (U-16).
export function renderMediaNote(reason, { lang, capMb = 40 } = {}) {
  const L = labelsFor(lang);
  const key = MEDIA_NOTE_KEYS[reason] || MEDIA_NOTE_KEYS.missing;
  const text = reason === 'type' ? `${LABELS.tr.noteType} / ${LABELS.en.noteType}` : fill(L[key], { mb: capMb });
  return `<p class="nomedia">${escHtml(text)}</p>\n`;
}

export function renderMediaOff(count, { lang } = {}) {
  const L = labelsFor(lang);
  return `<p class="nomedia">${escHtml(fill(L.mediaOff, { n: count }))}</p>\n`;
}

const pickName = (o, lang) => {
  const a = typeof o.name === 'string' ? o.name : '';
  const b = typeof o.nameEn === 'string' ? o.nameEn : '';
  return lang === 'en' ? (b || a) : (a || b);
};

// r: { id, name, nameEn, createdAt, auto, itemCount, gameDate }
export function renderRound(r, { lang, tz, index = 0 } = {}) {
  const L = labelsFor(lang);
  const at = validTime(r.createdAt);
  const head = r.auto ? escHtml(L.roundAuto) : `${escHtml(L.round)}: ${userText(pickName(r, lang))}`;
  const out = [`<article class="round" id="${safeId(r.id, 'r', index)}">`, `<h3>${at !== null ? `${timeTag(at, tz)} ` : ''}${head}</h3>`];
  const gd = formatGameDate(r.gameDate);
  const lines = [];
  if (gd) lines.push(`${escHtml(L.gameDate)}: ${escHtml(gd)}`);
  if (Number.isInteger(r.itemCount) && r.itemCount >= 0) lines.push(`${escHtml(L.itemCount)}: ${r.itemCount}`);
  if (lines.length) out.push(`<p class="line">${lines.join(' · ')}</p>`);
  out.push('</article>');
  return out.join('\n') + '\n';
}

// c: { id, title, mode, outcome, gameDate, at, civilians, losses: tallyReports satirlari }
export function renderBattle(c, { lang, tz, index = 0, outcomeLabels = {} } = {}) {
  const L = labelsFor(lang);
  const at = validTime(c.at);
  const kind = c.mode === 'strike' ? L.strike : L.battle;
  const out = [`<article class="battle" id="${safeId(c.id, 'c', index)}">`,
    `<h3>${at !== null ? `${timeTag(at, tz)} ` : ''}${escHtml(kind)}: ${userText(c.title || '-')}</h3>`];
  const lines = [];
  const lab = outcomeLabels[c.outcome];
  if (lab) lines.push(`${escHtml(L.outcome)}: ${escHtml(lang === 'en' ? lab.en : lab.tr)}`);
  const gd = formatGameDate(c.gameDate);
  if (gd) lines.push(`${escHtml(L.gameDate)}: ${escHtml(gd)}`);
  const f = (n) => Math.floor(n).toLocaleString(L.locale);
  if (Number.isFinite(c.civilians) && c.civilians > 0) lines.push(`${escHtml(L.civilians)}: ${f(c.civilians)}`);
  const lost = (c.losses || []).map((x) => `${sideName(x, L)} ${[['personnel', 'lostPeople'], ['vehicles', 'lostVehicles']].filter(([k]) => x[k] > 0).map(([k, l]) => fill(escHtml(L[l]), { n: f(x[k]) })).join(', ')}`);
  if (lost.length) lines.push(`${escHtml(L.losses)}: ${lost.join('; ')}`);
  if (lines.length) out.push(`<p class="line">${lines.join(' · ')}</p>`);
  out.push('</article>');
  return out.join('\n') + '\n';
}

// SPEC-v44 2.4. e: { id, at, kind: 'land' | 'pact' | 'pactEnd' | 'politics' | 'crisis', text, note?, lines: [[etiket anahtari, 'YYYY-MM-DD']], vis }
const EVENT_KEYS = { land: 'evLand', pactEnd: 'evPactEnd', politics: 'evPolitics', crisis: 'evCrisis' };
export function renderEvent(e, { lang, tz, index = 0 } = {}) {
  const L = labelsFor(lang);
  const at = validTime(e.at);
  const out = [`<article class="event" id="${safeId(e.id, 'e', index)}">`,
    `<h3>${at !== null ? `${timeTag(at, tz)} ` : ''}${EVENT_KEYS[e.kind] ? `${escHtml(L[EVENT_KEYS[e.kind]])}: ` : ''}${userText(e.text)}${visBadge(e.vis, L)}</h3>`];
  if (e.note) out.push(userText(e.note, 'div', 'text'));
  const lines = (e.lines || []).map(([k, d]) => [L[k], formatGameDate(d)]).filter((x) => x[1]).map(([k, d]) => `${escHtml(k)}: ${escHtml(d)}`);
  if (lines.length) out.push(`<p class="line">${lines.join(' · ')}</p>`);
  out.push('</article>');
  return out.join('\n') + '\n';
}

const TALLY_COLS = [['personnel', 'colPersonnel'], ['killed', 'colKilled'], ['wounded', 'colWounded'], ['captured', 'colCaptured'],
  ['vehicles', 'colVehicles'], ['damaged', 'colDamaged'], ['civilians', 'colCivilians']];

function sideName(n, L) {
  if (!n || n.unknown) return escHtml(L.unknownSide);
  if (n.deleted) return n.name ? fill(escHtml(L.deletedSide), { name: userText(n.name) }) : escHtml(L.deletedSideNoName);
  return n.name ? userText(n.name) : escHtml(L.deletedSideNoName);
}

// tally: shared/casualty.js tallyReports sonucu. capNote: kayit tavani doluysa tavan sayisi; kept: yalniz toplami kalan catisma sayisi
export function renderTally(tally, { lang, capNote = 0, kept = 0 } = {}) {
  const L = labelsFor(lang);
  const t = isObj(tally) ? tally : { rows: [], joint: [], totals: {}, counted: 0 };
  const f = (n) => Number(n || 0).toLocaleString(L.locale, { maximumFractionDigits: 0 });
  const out = ['<section id="bilanco">', `<h2>${escHtml(L.tallyTitle)}</h2>`];
  if (!t.counted) out.push(`<p class="empty">${escHtml(L.tallyNone)}</p>`);
  else {
    out.push('<div class="table-wrap">', '<table>', `<caption>${escHtml(L.tallyCaption)}</caption>`, '<thead><tr>',
      `<th scope="col">${escHtml(L.colSide)}</th>${TALLY_COLS.map(([, k]) => `<th scope="col">${escHtml(L[k])}</th>`).join('')}`,
      '</tr></thead>', '<tbody>');
    for (const row of t.rows || []) {
      out.push(`<tr><th scope="row">${sideName(row, L)}</th>${TALLY_COLS.map(([k]) => `<td>${f(row[k])}</td>`).join('')}</tr>`);
    }
    for (const j of t.joint || []) {
      const names = (j.names || []).map((n) => sideName(n, L)).join(', ');
      out.push(`<tr><th scope="row">${fill(escHtml(L.joint), { name: names })}</th>${TALLY_COLS.map(([k]) => `<td>${k === 'civilians' ? f(j.civilians) : ''}</td>`).join('')}</tr>`);
    }
    const tot = t.totals || {};
    out.push('</tbody>', `<tfoot><tr><th scope="row">${escHtml(L.total)}</th>${TALLY_COLS.map(([k]) => `<td>${f(tot[k])}</td>`).join('')}</tr></tfoot>`,
      '</table>', '</div>');
    // SPEC-v22 2.10: tanimli hava grubunun payi yalniz varken (hava grupsuz bilanco bayt bayt ayni)
    if (Number(tot.crew) > 0) out.push(`<p class="line">${escHtml(fill(L.tallyCrew, { n: f(tot.crew) }))}</p>`);
    if (Number(tot.airWing) > 0) out.push(`<p class="line">${escHtml(fill(L.tallyAirWing, { n: f(tot.airWing) }))}</p>`);
  }
  if (capNote) out.push(`<p class="line">${escHtml(fill(kept ? L.battlesKept : L.battlesCap, { n: capNote, k: kept }))}</p>`);
  out.push('</section>');
  return out.join('\n') + '\n';
}

export function renderFoot({ lang } = {}) {
  const L = labelsFor(lang);
  return `</main>\n<footer><p>${escHtml(L.foot)}</p></footer>\n</body>\n${CHRONICLE_END}\n`;
}
