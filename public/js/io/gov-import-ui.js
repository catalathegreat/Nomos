// Zorby Map: kurgusal Model BM kriz haritasi. Hukumet kartini Excel'den alma penceresi (docs/SPEC-v35.md 5): dosya sec (.xlsx,
// en cok 20 MB) ya da Excel/Google E-Tablolar'dan kopyalanan tabloyu yapistir; onizleme tablosu (bolum, alan, deger, "metin
// olarak alindi" isareti, notlar ve uyarilar); karttaki degerler icin iki secenek (uzerine yaz ya da yalniz bos alanlari doldur);
// onay tek gov:update gonderir (Ctrl+Z tek adimda geri alir). Rakamlar komitenin kendi senaryosudur; gercek ulke verisi yok.
// Ayristirma saf modullerde (shared/xlsx.js, shared/gov-import.js); burada yalniz pencere ve kartla birlestirme var. Tarayicida
// acici DecompressionStream('deflate-raw'); yoksa iki dilli hata ve yapistirma onerisi. Testte acici setGovImportInflater ile
// verilir. Yalniz Kriz Masasi kullanir (delege kart yazamaz). Zararsiz egitim yazilimi.
// SPEC-v39 8: para listesi (shared/currencies.js) pencere acilinca dinamik yuklenir; para adlari koda eslenir, baska paradaki tutar
// iki kur biliniyorsa (oturumun kur tablosu ya da baslangic kuru) kartin parasina cevrilir. Kur notu "1 A = x B" ise onizlemede
// "Kura uygula" dugmesi cikar (Kriz Masasi tiklar: fx:update cift ayari; kendiliginden yazilmaz). Liste yuklenemezse bugunku davranis.
import { store } from '../store.js';
import { op } from '../api.js';
import { el, clear, modal, toast, errorMessage, showFieldError } from '../ui.js';
import { markWrite, syncOfflineControls } from '../offline.js';
import { t, label } from '/shared/i18n.js';
import { GOV_SECTIONS, FIELD_SECTIONS, GOV_LIMITS, GOV_BYTES_MAX, govField, normalizeGov, govBytes, isGovKey } from '/shared/gov.js';
import { importXlsx, parsePasted, labelKey, rawText, PASTE_MAX, FLOW_KEYS } from '/shared/gov-import.js';
import { outOfLimits } from '/shared/gov-units.js';
import { inflateRawStream } from '/shared/xlsx.js';
import * as M from '../gov-model.js';

export const FILE_MAX = 20 * 1024 * 1024; // secilen dosya (KML ice aktarma ile ayni sinir)
export const IMPORT_MODES = Object.freeze(['replace', 'fill']); // ilki varsayilan: mevcut degerlerin uzerine yaz
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------- para listesi ve kur tablosu (SPEC-v39 8)

let currenciesP = null;
function loadCurrencies() {
  if (!currenciesP) currenciesP = import('/shared/currencies.js').catch(() => { currenciesP = null; return null; });
  return currenciesP;
}
const fxNow = () => {
  const st = store.raw && store.raw.session && store.raw.session.settings;
  return st && isObj(st.fx) ? st.fx : null;
};

// ---------------------------------------------------------------- acici

// undefined: tarayicidan bul; null: acici yok (eski tarayici); islev: verilen acici (test node:zlib verir)
let inflaterOverride;
export function setGovImportInflater(fn) {
  inflaterOverride = fn === null || typeof fn === 'function' ? fn : undefined;
}

// DecompressionStream var ve 'deflate-raw' bicimini biliyorsa tarayici acicisi; yoksa null
export function browserInflater() {
  const DS = globalThis.DecompressionStream;
  if (typeof DS !== 'function') return null;
  try { new DS('deflate-raw'); } catch { return null; }
  return inflateRawStream;
}

function inflater() {
  return inflaterOverride !== undefined ? inflaterOverride : browserInflater();
}

export function noInflateText() {
  return t('Bu tarayıcı .xlsx dosyasını açamıyor (sıkıştırılmış dosya desteği yok). Excel ya da Google E-Tablolar\'da sayfayı seçip kopyalayın ve aşağıdaki "Tabloyu yapıştır" kutusuna yapıştırın.',
    'This browser cannot open .xlsx files (no support for compressed files). Select the sheet in Excel or Google Sheets, copy it and paste it into the "Paste a table" box below.');
}

// Okuyucunun iki dilli hatasi (bilingualError: message TR, messageEn EN) etkin dilde; digerleri errorMessage
export function importErrorText(e) {
  if (e && e.code === 'noInflate') return noInflateText();
  if (e && typeof e.message === 'string' && typeof e.messageEn === 'string') return t(e.message, e.messageEn);
  return errorMessage(e);
}

// ---------------------------------------------------------------- kartla birlestirme (saf)

// Liste satirinin kimligi: "yalniz bos alanlari doldur" seceneginde ayni satir ikinci kez eklenmez
const ROW_ID = {
  relations: (r) => (r.code ? `#${r.code}` : labelKey(r.name)),
  regions: (r) => labelKey(r.name),
  cabinet: (r) => `${labelKey(r.role)}|${labelKey(r.name)}`,
  parties: (r) => labelKey(r.name),
  security: (r) => labelKey(r.name),
  events: (r) => `${r.date || ''}|${String(r.text || '').trim()}`,
};
export const IMPORT_LISTS = Object.freeze(Object.keys(ROW_ID));
const extraId = (r) => labelKey(r.label);

// Dis iliskide ayni ulke mi: iki satirda da kod varsa kod; birinde kod yoksa ad (dosyadaki kodsuz "Namibia" karttaki kodlu
// "Namibia" satirinin aynisidir; inceleme 2a bulgu 4)
export function sameRelation(a, b) {
  if (!a || !b) return false;
  if (a.code && b.code) return a.code === b.code;
  const k = labelKey(a.name);
  return !!k && k === labelKey(b.name);
}
const SAME_ROW = { relations: sameRelation };

function appendRows(old, add, idOf, max, cut, name, same = null) {
  const out = old.slice();
  const seen = new Set(old.map(idOf));
  let dropped = 0;
  for (const r of add) {
    const id = idOf(r);
    if (id && seen.has(id)) continue;
    if (same && out.some((x) => same(x, r))) continue;
    if (out.length >= max) { dropped++; continue; }
    seen.add(id);
    out.push(r);
  }
  if (dropped) cut[name] = dropped;
  return out;
}

// Ice aktarmanin yamasi (shared/gov-import.js) + karttaki hal -> gonderilecek gov:update yamasi. gov:update bolum duzeyinde
// degistirir; bu yuzden birlestirme burada yapilir:
//   replace (varsayilan): dosyadaki alan karttakinin yerine gecer; dosyada olan liste (ve komitenin kendi satirlari, bolum
//                         bolum) tamamen dosyadakiyle degisir.
//   fill: karttaki deger korunur, yalniz bos alanlar dolar; liste satirlari sona eklenir (ayni satir ikinci kez eklenmez).
// Iki secenekte de dosyada olmayan alan ve liste oldugu gibi kalir. Degismeyen bolum yamaya girmez.
// Karttaki is gucunu asan issiz ya da calisan sayisi alinmaz (limits; sunucu butun yamayi reddederdi, SPEC-v40 E-18).
// Dosyadaki metin karttaki sayinin yerine gecmez (kept, SPEC-v49 E-3): okunamayan tutar hesaplari bozardi.
// Doner: { patch, cut: { liste: dusen satir }, limits: ['bolum.alan'], bytes, tooLarge, card: birlesmis kart }
export function mergeImport(card, patch, mode = 'replace', owner = card && card.id) {
  const cur = isObj(card) ? card : {};
  const p = isObj(patch) ? patch : {};
  const fill = mode === 'fill';
  const next = {};
  const cut = {};
  for (const k of ['currency', 'currencyNote']) {
    if (typeof p[k] !== 'string' || !p[k]) continue;
    if (fill && cur[k]) continue;
    next[k] = p[k];
  }
  for (const sec of FIELD_SECTIONS) {
    if (!isObj(p[sec])) continue;
    const base = isObj(cur[sec]) ? cur[sec] : {};
    next[sec] = fill ? { ...p[sec], ...base } : { ...base, ...p[sec] };
  }
  for (const k of FLOW_KEYS) if (p[k] !== undefined && !(fill && cur[k])) next[k] = p[k];
  const limits = [];
  const kept = [];
  for (const sec of FIELD_SECTIONS) {
    for (const key of isObj(p[sec]) ? Object.keys(p[sec]) : []) {
      const was = isObj(cur[sec]) ? cur[sec][key] : undefined;
      if (typeof was === 'number' && typeof next[sec][key] === 'string') { next[sec][key] = was; kept.push(`${sec}.${key}`); continue; }
      if (next[sec][key] === was || !outOfLimits(sec, key, next[sec][key], { ...cur, ...next }, cur.model ? 0.1 : 0)) continue;
      if (was === undefined) delete next[sec][key]; else next[sec][key] = was;
      limits.push(`${sec}.${key}`);
    }
  }
  if (isObj(p.extra)) {
    const base = isObj(cur.extra) ? cur.extra : {};
    const out = { ...base };
    for (const sec of FIELD_SECTIONS) {
      const add = Array.isArray(p.extra[sec]) ? p.extra[sec] : [];
      if (!add.length) continue;
      const old = Array.isArray(base[sec]) ? base[sec] : [];
      out[sec] = fill ? appendRows(old, add, extraId, GOV_LIMITS.extra, cut, `extra.${sec}`) : add.slice(0, GOV_LIMITS.extra);
    }
    next.extra = out;
  }
  for (const k of IMPORT_LISTS) {
    const add = Array.isArray(p[k]) ? p[k] : [];
    if (!add.length) continue;
    const old = Array.isArray(cur[k]) ? cur[k] : [];
    next[k] = fill ? appendRows(old, add, ROW_ID[k], GOV_LIMITS[k], cut, k, SAME_ROW[k] || null) : add.slice(0, GOV_LIMITS[k]);
  }
  const before = normalizeGov(cur, owner) || {};
  const after = normalizeGov({ ...cur, ...next }, owner);
  const out = {};
  for (const k of Object.keys(next)) {
    const a = after && after[k] !== undefined ? after[k] : null;
    const b = before[k] !== undefined ? before[k] : null;
    // bagli ekonomide dosyadaki tutar bugunkudur, karttaki acilis gununun fiyatiyla durur: ayni sayi ayni tutar degildir
    if (JSON.stringify(a) !== JSON.stringify(b) || (cur.model && FLOW_KEYS.includes(k))) out[k] = a;
  }
  // dosyadan alinan alanlar (bagli ekonomide sunucu bunlari sok degil yeni denge sayar)
  const fields = FLOW_KEYS.filter((k) => next[k] !== undefined);
  for (const sec of FIELD_SECTIONS) {
    for (const key of isObj(p[sec]) ? Object.keys(p[sec]) : []) {
      if (limits.includes(`${sec}.${key}`) || kept.includes(`${sec}.${key}`) || (fill && isObj(cur[sec]) && cur[sec][key] !== undefined)) continue;
      fields.push(`${sec}.${key}`);
    }
  }
  const bytes = after ? govBytes(after) : 0;
  return { patch: out, fields, cut, limits, kept, bytes, tooLarge: bytes > GOV_BYTES_MAX, card: after };
}

// Onizleme satiri kartta zaten var mi ("yalniz bos alanlari doldur" seceneginde korunur ya da eklenmez)
export function rowOnCard(card, row) {
  if (!isObj(card) || !row || row.skipped) return false;
  const sec = row.section;
  if (sec === 'meta' || sec === 'top') return !!card[row.key];
  if (row.extra) {
    const list = isObj(card.extra) && Array.isArray(card.extra[sec]) ? card.extra[sec] : [];
    return list.some((r) => extraId(r) === labelKey(row.label));
  }
  if (FIELD_SECTIONS.includes(sec)) {
    const v = isObj(card[sec]) ? card[sec][row.key] : undefined;
    return v !== undefined && v !== null && v !== '';
  }
  if (!ROW_ID[sec] || !Array.isArray(card[sec])) return false;
  const like = {
    relations: { name: row.label, code: row.code },
    regions: { name: row.label },
    cabinet: { role: row.label, name: row.value },
    parties: { name: row.label },
    security: { name: row.label },
    events: { text: row.value },
  }[sec];
  const id = ROW_ID[sec](like);
  return card[sec].some((r) => ROW_ID[sec](r) === id || (SAME_ROW[sec] ? SAME_ROW[sec](r, like) : false));
}

// ---------------------------------------------------------------- metinler

const PASTE_KINDS = [
  ['auto', t('Kendiliğinden tanı', 'Detect automatically')],
  ['politics', t('Genel bilgiler ve ekonomi', 'General information and economy')],
  ['ministries', t('Kabine', 'Cabinet')],
  ['parties', t('Siyasi partiler', 'Political parties')],
  ['military', t('Güvenlik kurumları (personel bloğu)', 'Security institutions (personnel block)')],
  ['status', t('Olaylar', 'Events')],
];

const sectionLabel = (key) => {
  if (key === 'meta') return t('Genel', 'General');
  if (key === 'top') key = 'econ';
  const s = GOV_SECTIONS.find((x) => x.key === key);
  return s ? label(s) : key;
};

function fieldName(row) {
  if (row.section === 'meta') return row.key === 'currencyNote' ? t('Kur notu', 'Exchange rate note') : t('Para birimi', 'Currency');
  if (row.section === 'events') return t('Olay', 'Event');
  if (row.section === 'top') return label(M.NODE_NAMES[row.key]);
  if (!row.extra && row.key && FIELD_SECTIONS.includes(row.section)) {
    const f = govField(row.section, row.key);
    if (f) return label(f);
  }
  return row.label || '';
}

// Onizlemedeki deger: alan turune gore bicimli (tutar tam yazilir, birim dosyanin para birimi)
function valueText(row, currency = '') {
  if (row.skipped) return rawText(row.raw);
  const v = row.value;
  const sec = row.section;
  if (!row.extra && row.key && FIELD_SECTIONS.includes(sec)) {
    const f = govField(sec, row.key);
    if (f) {
      const text = M.fieldText(f, v) || rawText(row.raw);
      return f.type === 'money' && typeof v === 'number' && currency ? `${text} ${currency}` : text;
    }
  }
  if (sec === 'top') return [M.groupedText(v), currency].filter(Boolean).join(' ');
  if (sec === 'relations') return `${v} / 10`;
  if (sec === 'regions') return v ? M.levelLabel(v) : rawText(row.raw);
  if (sec === 'parties') {
    const members = Number.isInteger(row.members) && row.members > 0 ? t('{n} üye', row.members === 1 ? '1 member' : '{n} members', { n: row.members }) : '';
    return [v, members].filter(Boolean).join(' · ');
  }
  if (sec === 'security' && isObj(v)) {
    const cols = M.LIST_SPECS.security.cols.filter((c) => c.kind === 'level');
    const parts = cols.filter((c) => v[c.key]).map((c) => `${c.label}: ${M.levelLabel(v[c.key])}`);
    if (v.note) parts.push(v.note);
    return parts.join(' · ');
  }
  return v === null || v === undefined ? rawText(row.raw) : String(v);
}

const noteText = (n) => (n && n.tr ? t(n.tr, n.en || n.tr) : '');
// Karttaki sayinin yerine gecmeyen metin
const keptText = (n) => (n && n.code === 'currencyOther' ? t('Kartın para biriminden farklı; karttaki değer kalır', 'Differs from the sheet currency; the value in the country status stays')
  : t('Sayı olarak okunamadı; karttaki değer kalır', 'Could not be read as a number; the value in the country status stays'));
const where = (x) => [x.sheet, x.cell].filter(Boolean).join(' ');

// EN tekil ve cogul ayri metindir (TR'de sayidan sonra ad tekil kalir)
export function countsText(c) {
  const parts = [];
  const add = (n, tr, one, many) => { if (n) parts.push(t(tr, n === 1 ? one : many, { n })); };
  add(c.fields, '{n} alan', '1 field', '{n} fields');
  add(c.extra, '{n} komitenin kendi satırı', '1 committee row', '{n} committee rows');
  add(c.relations, '{n} dış ilişki', '1 foreign relation', '{n} foreign relations');
  add(c.regions, '{n} bölge', '1 region', '{n} regions');
  add(c.cabinet, '{n} kabine üyesi', '1 cabinet member', '{n} cabinet members');
  add(c.parties, '{n} siyasi parti', '1 political party', '{n} political parties');
  add(c.security, '{n} güvenlik kurumu', '1 security institution', '{n} security institutions');
  add(c.events, '{n} olay', '1 event', '{n} events');
  return parts.join(', ');
}

// ---------------------------------------------------------------- pencere

let seq = 0;
let open = null; // acik pencerenin durumu (testler ve ikinci acilis)

// Excel'den alma penceresi. opts: { name (baslikta yerin adi), resolveCode(ad) -> ulke/devlet kodu ya da null }.
// Doner: pencere kapaninca gonderilen yama (vazgecilirse null)
export function openGovImport(owner, { name = '', resolveCode = null } = {}) {
  if (!isGovKey(owner)) return Promise.resolve(null);
  if (!store.isAdmin() || store.isViewingAs()) {
    toast(t('Excel\'den alma yalnız Kriz Masası içindir.', 'Importing from Excel is for the Crisis Staff only.'), 'error', 5000);
    return Promise.resolve(null);
  }
  const id = ++seq;
  loadCurrencies(); // SPEC-v39 8: onizlemeden once hazir olsun
  const s = { owner, res: null, source: '', mode: 'replace', reading: 0, resolveCode: typeof resolveCode === 'function' ? resolveCode : null };
  const fileId = `gov-imp-file-${id}`;
  const kindId = `gov-imp-kind-${id}`;
  const pasteId = `gov-imp-paste-${id}`;
  const modeName = `gov-imp-mode-${id}`;

  s.err = el('p.gov-err.gov-imp-err', { hidden: true });
  s.status = el('p.gov-note.gov-imp-status', { role: 'status', 'aria-live': 'polite' });
  s.preview = el('div.gov-imp-preview');

  s.file = el('input.gov-imp-file-input', {
    id: fileId, type: 'file', accept: '.xlsx,.xlsm,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    dataset: { field: 'gov.import.file' },
  });
  s.file.addEventListener('change', (e) => {
    const files = (e && e.target && e.target.files) || s.file.files;
    const f = files && files[0];
    if (f) readFile(s, f);
  });
  const noInflate = inflater() ? null : el('p.gov-reason.gov-imp-noinflate', {}, noInflateText());

  s.kind = el('select.input.gov-select', { id: kindId, dataset: { field: 'gov.import.kind' } },
    ...PASTE_KINDS.map(([v, text]) => el('option', { value: v }, text)));
  s.kind.value = 'auto';
  s.paste = el('textarea.input.gov-area.gov-imp-paste', {
    id: pasteId, rows: 5, maxLength: PASTE_MAX, spellcheck: 'false', dataset: { field: 'gov.import.paste' },
  });
  // yapistirinca kendiliginden onizler; elle yazilan metin "Onizle" ile
  s.paste.addEventListener('paste', () => { setTimeout(() => { if (open === s && s.paste.value.trim()) previewPaste(s); }, 0); });
  const previewBtn = el('button.btn.sm', { type: 'button', dataset: { field: 'gov.import.preview' }, onclick: () => previewPaste(s) }, t('Önizle', 'Preview'));

  const radios = IMPORT_MODES.map((m) => {
    const box = el('input', { type: 'radio', name: modeName, value: m, id: `${modeName}-${m}`, dataset: { field: `gov.import.mode.${m}` } });
    box.checked = m === s.mode;
    box.addEventListener('change', () => { if (box.checked) { s.mode = m; renderPreview(s); } });
    const [title, hint] = m === 'replace'
      ? [t('Mevcut değerlerin üzerine yaz', 'Overwrite existing values'),
        t('Dosyadaki değer karttakinin yerine geçer; dosyada olan listeler (dış ilişkiler, bölgeler, kabine, siyasi partiler, güvenlik kurumları, olaylar, komitenin kendi satırları) tamamen dosyadakiyle değişir.',
          'The value in the file replaces the one in the country status; lists in the file (foreign relations, regions, cabinet, political parties, security institutions, events, committee rows) are replaced entirely.')]
      : [t('Yalnız boş alanları doldur', 'Only fill empty fields'),
        t('Karttaki değerler korunur; dosyadaki liste satırları karttaki listelerin sonuna eklenir (aynı satır ikinci kez eklenmez).',
          'Values in the country status are kept; list rows from the file are added to the end of the lists in the country status (the same row is not added twice).')];
    const hintId = `${modeName}-${m}-hint`;
    box.setAttribute('aria-describedby', hintId);
    return el('label.gov-imp-radio', { for: box.id }, box, el('span.gov-imp-radio-text', {},
      el('span.gov-imp-radio-title', {}, title), el('span.gov-imp-radio-hint', { id: hintId }, hint)));
  });
  s.radios = radios.map((r) => r.querySelector('input'));

  const body = el('div.gov-imp-body', {},
    el('p.gov-note', {}, t('Komitenin kendi ülke dosyası (.xlsx) ya da Excel\'den kopyalanan tablo. Önce önizleme görünür; onaylayınca tek işlemle ülke durumuna yazılır ve Ctrl+Z ile geri alınır.',
      'The committee\'s own country file (.xlsx) or a table copied from Excel. A preview comes first; on confirmation it is written to the country status in a single action, and Ctrl+Z undoes it.')),
    el('section.gov-imp-src', {},
      el('h4.gov-sec-title', {}, t('Dosya', 'File')),
      el('label.gov-imp-file', { for: fileId }, el('span.gov-label', {}, t('Excel dosyası seç (.xlsx, en çok 20 MB)', 'Choose an Excel file (.xlsx, at most 20 MB)')), s.file),
      noInflate),
    el('section.gov-imp-src', {},
      el('h4.gov-sec-title', {}, t('Ya da tabloyu yapıştır', 'Or paste a table')),
      el('div.gov-field', {}, el('label.gov-label', { for: kindId }, t('Tablonun içeriği', 'What the table holds')), el('div.gov-control', {}, s.kind)),
      el('label.gov-label', { for: pasteId }, t('Excel ya da Google E-Tablolar\'dan kopyalanan hücreler (etiket solda, değer sağında)', 'Cells copied from Excel or Google Sheets (label on the left, value on its right)')),
      s.paste,
      el('div.gov-actions', {}, previewBtn)),
    s.err,
    s.status,
    el('fieldset.gov-imp-mode', {}, el('legend.gov-sec-title', {}, t('Kartta değeri olan alanlar', 'Fields that already have a value')), ...radios,
      el('p.gov-note', {}, t('Dosyada olmayan alanlar ve listeler iki seçenekte de olduğu gibi kalır. Kasa hareketleri, görünürlük ve not değişmez.',
        'Fields and lists that are not in the file stay as they are with both options. Treasury movements, visibility and the note do not change.'))),
    s.preview);

  const offs = [store.on('connection', () => syncButtons(s))];
  open = s;
  return modal({
    title: name ? t('Excel\'den al: {name}', 'Import from Excel: {name}', { name }) : t('Excel\'den al', 'Import from Excel'),
    body,
    wide: true, extraClass: 'gov-import-modal', outsideCloses: false, autoFocusInput: false, undo: true,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Ülke durumuna aktar', 'Import into the country status'), kind: 'primary', onClick: () => confirmImport(s) },
    ],
    onOpen: (mctx) => {
      s.box = mctx.box;
      s.ok = mctx.box.querySelector('.modal-foot .btn.primary');
      if (s.ok) { markWrite(s.ok); s.ok.dataset.field = 'gov.import.ok'; }
      mctx.afterWork = () => syncButtons(s);
      syncButtons(s);
    },
  }).then((v) => {
    for (const off of offs) off();
    if (open === s) open = null;
    return v || null;
  });
}

// Onay dugmesi: onizleme yoksa pasif; baglanti yokken de pasif (offline.js isareti once silinir, yoksa baglanti gelince
// onizlemesiz dugme acilirdi)
function syncButtons(s) {
  if (!s.box) return;
  if (s.ok) {
    delete s.ok.dataset.zmOffline;
    s.ok.disabled = !s.res || !hasData(s.res);
  }
  syncOfflineControls(s.box, store.connected);
}

const hasData = (res) => !!res && isObj(res.patch) && Object.keys(res.patch).length > 0;

function setError(s, msg, field = null) {
  showFieldError(s.err, msg, field);
}

async function readFile(s, file) {
  const token = ++s.reading;
  setError(s, '');
  const nameOk = /\.(xlsx|xlsm)$/i.test(String(file.name || ''));
  const done = (msg) => {
    if (token !== s.reading) return;
    s.status.textContent = '';
    setError(s, msg, s.file);
    try { s.file.value = ''; } catch { /* tarayici izin vermedi */ }
  };
  if (!nameOk) {
    done(t('Yalnız .xlsx dosyası alınır. Eski .xls ya da .csv dosyasını Excel\'de ".xlsx" olarak kaydedin ya da tabloyu kopyalayıp yapıştırın.',
      'Only .xlsx files can be imported. Save an old .xls or .csv file as ".xlsx" in Excel, or copy the table and paste it.'));
    return;
  }
  if (Number(file.size) > FILE_MAX) {
    done(t('Dosya 20 MB sınırını aşıyor.', 'The file exceeds the 20 MB limit.'));
    return;
  }
  const inflate = inflater();
  if (!inflate) {
    done(noInflateText());
    try { s.paste.focus(); } catch { /* odak verilemedi */ }
    return;
  }
  s.status.textContent = t('{name} okunuyor…', 'Reading {name}…', { name: file.name });
  let res;
  try {
    const buf = await file.arrayBuffer();
    const currencies = await loadCurrencies();
    res = await importXlsx(new Uint8Array(buf), { inflateRaw: inflate, resolveCode: s.resolveCode || undefined, currencies: currencies || undefined, fx: fxNow() });
  } catch (e) {
    done(importErrorText(e));
    return;
  }
  if (token !== s.reading || open !== s) return;
  try { s.file.value = ''; } catch { /* tarayici izin vermedi */ }
  setResult(s, res, file.name);
}

function previewPaste(s) {
  const token = ++s.reading; // yolda olan dosya okumasi artik sonucu yazmaz
  setError(s, '');
  const text = s.paste.value;
  if (!text.trim()) {
    setError(s, t('Kutuya Excel\'den kopyalanan bir tablo yapıştırın.', 'Paste a table copied from Excel into the box.'), s.paste);
    return Promise.resolve();
  }
  const kind = s.kind.value || 'auto';
  return loadCurrencies().then((currencies) => {
    if (token !== s.reading || open !== s) return;
    let res;
    try {
      res = parsePasted(text, { kind, resolveCode: s.resolveCode || undefined, currencies: currencies || undefined, fx: fxNow() });
    } catch (e) {
      setError(s, importErrorText(e), s.paste);
      return;
    }
    setResult(s, res, '');
  });
}

function setResult(s, res, fileName) {
  s.res = res;
  s.source = fileName;
  s.status.textContent = fileName
    ? t('{name} okundu: önizleme aşağıda.', '{name} was read: the preview is below.', { name: fileName })
    : t('Yapıştırılan tablo okundu: önizleme aşağıda.', 'The pasted table was read: the preview is below.');
  if (!hasData(res)) {
    setError(s, t('Alınacak bilgi bulunamadı. Etiketler bir sütunda, değerler hemen sağındaki sütunda olmalı.',
      'No importable information was found. Labels must be in one column and values in the column right next to it.'), fileName ? s.file : s.paste);
  }
  renderPreview(s);
  syncButtons(s);
}

function renderPreview(s) {
  clear(s.preview);
  const res = s.res;
  if (!res) return;
  const card = store.rawGov(s.owner);
  const fill = s.mode === 'fill';
  const merged = mergeImport(card, res.patch, s.mode, s.owner);
  const out = [];
  const total = countsText(res.counts || {});
  out.push(el('h4.gov-sec-title', {}, t('Önizleme', 'Preview')));
  if (total) out.push(el('p.gov-imp-counts', {}, t('Dosyada bulunan: {list}.', 'Found in the file: {list}.', { list: total })));

  // listelerin ne olacagi: iki secenegin farki burada acikca yazilir
  const lists = [];
  for (const k of IMPORT_LISTS) {
    const n = Array.isArray(res.patch[k]) ? res.patch[k].length : 0;
    if (!n) continue;
    const old = card && Array.isArray(card[k]) ? card[k].length : 0;
    const now = merged.card && Array.isArray(merged.card[k]) ? merged.card[k].length : 0;
    const sec = sectionLabel(k);
    if (!fill) {
      lists.push(old
        ? t('{section}: karttaki {old} satır dosyadaki {n} satırla değişir.', old === 1
          ? (n === 1 ? '{section}: the 1 row in the country status is replaced by the 1 row in the file.' : '{section}: the 1 row in the country status is replaced by the {n} rows in the file.')
          : (n === 1 ? '{section}: the {old} rows in the country status are replaced by the 1 row in the file.' : '{section}: the {old} rows in the country status are replaced by the {n} rows in the file.'),
        { section: sec, old, n })
        : t('{section}: dosyadaki {n} satır yazılır.', n === 1 ? '{section}: the 1 row in the file is written.' : '{section}: the {n} rows in the file are written.', { section: sec, n }));
    } else {
      const add = Math.max(0, now - old);
      const en = n === 1 ? (add === 1 ? '{section}: the 1 row in the file is added.' : '{section}: the 1 row in the file is not added.')
        : add === 1 ? '{section}: 1 of the {n} rows in the file is added.' : '{section}: {add} of the {n} rows in the file are added.';
      lists.push(t('{section}: dosyadaki {n} satırdan {add} tanesi eklenir.', en, { section: sec, n, add }));
    }
    if (merged.cut[k]) lists.push(t('{section}: liste sınırı nedeniyle {n} satır eklenemez.', merged.cut[k] === 1 ? '{section}: 1 row cannot be added because of the list limit.' : '{section}: {n} rows cannot be added because of the list limit.', { section: sec, n: merged.cut[k] }));
  }
  for (const id of merged.limits) {
    const f = govField(...id.split('.'));
    lists.push(t('{field}: karttaki iş gücünü aşıyor, alınmaz.', '{field}: more than the labour force in the country status, not imported.', { field: t(f.label, f.labelEn) }));
  }
  if (lists.length) out.push(el('ul.gov-imp-lists', {}, ...lists.map((x) => el('li', {}, x))));
  // SPEC-v39 8: kur notu "1 A = x B" kalibindaysa oneri (yazmaz; Kriz Masasi tiklar)
  const fxRow = fxHintRow(res.fxHint, s.owner);
  if (fxRow) out.push(fxRow);

  const warnings = Array.isArray(res.warnings) ? res.warnings : [];
  if (warnings.length) {
    out.push(el('p.gov-imp-warn-title', {}, t('Uyarılar ({n})', 'Warnings ({n})', { n: warnings.length })));
    out.push(el('ul.gov-imp-warn', {}, ...warnings.map((w) => {
      const at = [where(w), w.detail].filter(Boolean).join(' · ');
      const stays = (res.rows || []).some((r) => r.asText && r.sheet === w.sheet && r.cell === w.cell && merged.kept.includes(`${r.section}.${r.key}`));
      return el('li', {}, at ? `${at}: ` : '', stays ? keptText(w) : noteText(w));
    })));
  }
  const skipped = Array.isArray(res.skipped) ? res.skipped : [];
  if (skipped.length) {
    out.push(el('ul.gov-imp-skipped', {}, ...skipped.map((x) => el('li', {}, x.sheet ? `${x.sheet}: ` : '', noteText(x)))));
  }

  const rows = Array.isArray(res.rows) ? res.rows : [];
  if (rows.length) {
    const head = el('tr', {}, ...[t('Bölüm', 'Part'), t('Alan', 'Field'), t('Değer', 'Value'), t('Not', 'Note')].map((x) => el('th', { scope: 'col' }, x)));
    const body = rows.map((row) => {
      const kept = fill && rowOnCard(card, row);
      const stays = !row.extra && !row.skipped && merged.kept.includes(`${row.section}.${row.key}`);
      const over = stays || (!row.extra && merged.limits.includes(`${row.section}.${row.key}`));
      const notes = (Array.isArray(row.notes) ? row.notes : (row.note ? [row.note] : [])).filter((n) => n && n.code !== 'asText' && !(stays && n.code === 'currencyOther'));
      const noteCell = el('td.gov-imp-note', {});
      if (row.skipped || over) noteCell.append(el('span.gov-tag.gov-imp-tag', {}, t('Alınmadı', 'Not imported')));
      if (stays) noteCell.append(el('span.gov-imp-note-line', {}, keptText(row.note)));
      else if (row.asText && !row.extra && !row.skipped) noteCell.append(el('span.gov-tag.gov-imp-tag.gov-imp-text', {}, t('Metin olarak alındı', 'Taken as text')));
      if (kept) noteCell.append(el('span.gov-tag.gov-imp-tag', {}, (FIELD_SECTIONS.includes(row.section) || row.section === 'meta' || row.section === 'top') && !row.extra
        ? t('Kartta değer var; korunur', 'The country status has a value; kept')
        : t('Kartta var; eklenmez', 'Already in the country status; not added')));
      for (const n of notes) noteCell.append(el('span.gov-imp-note-line', {}, noteText(n)));
      const name = fieldName(row);
      const fieldCell = el('td', {}, el('span', {}, name || '–'), row.extra ? el('span.gov-imp-sub', {}, t('Komitenin kendi satırı', 'Committee row')) : null,
        where(row) ? el('span.gov-imp-sub', {}, where(row)) : null);
      return el(`tr${row.skipped || over ? '.skipped' : ''}${kept ? '.kept' : ''}`, { dataset: { section: row.section, key: row.key || '' } },
        el('td', {}, sectionLabel(row.section)), fieldCell, el('td.gov-imp-val', {}, valueText(row, res.patch.currency || (card && card.currency) || '') || '–'), noteCell);
    });
    out.push(el('div.gov-table-wrap.gov-imp-table-wrap', { tabindex: '0', role: 'region', 'aria-label': t('Önizleme tablosu', 'Preview table') },
      el('table.gov-table.gov-imp-table', {}, el('thead', {}, head), el('tbody', {}, ...body))));
  }
  if (merged.tooLarge) {
    out.push(el('p.gov-reason', {}, sizeText(merged.bytes)));
  } else if (hasData(res) && !Object.keys(merged.patch).length) {
    out.push(el('p.gov-reason', {}, unchangedText(merged)));
  }
  s.preview.append(...out);
}

// Kur notundan kur onerisi: "1 ZAR = 0,054 USD" ve [Kura uygula]. Tik fx:update cift ayarini gonderir (soldaki para oynar; kur
// ayari, sok degil). Ctrl+Z ile geri alinir.
function fxHintRow(h, owner) {
  if (!h || typeof h.a !== 'string' || typeof h.b !== 'string' || !(h.x > 0)) return null;
  const num = new Intl.NumberFormat(t('tr-TR', 'en-GB'), { maximumSignificantDigits: 6 }).format(h.x);
  const pair = `1 ${h.a} = ${num} ${h.b}`;
  const status = el('span.gov-imp-sub', { role: 'status', 'aria-live': 'polite' });
  const btn = el('button.btn.sm', { type: 'button', dataset: { field: 'gov.import.fx' } }, t('Kura uygula', 'Apply to the rates'));
  markWrite(btn);
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      await op('fx:update', { pair: { a: h.a, b: h.b, x: h.x }, forGov: owner });
      status.textContent = t('Kur tablosuna yazıldı: {pair}. Ctrl+Z ile geri alınır.', 'Written to the exchange rates: {pair}. Ctrl+Z undoes it.', { pair });
    } catch (e) {
      btn.disabled = false;
      status.textContent = errorMessage(e);
    }
  });
  return el('p.gov-note.gov-imp-fx', {},
    t('Kur notu okunabiliyor: {pair}. Kur tablosuna uygulanabilir (soldaki para oynar).', 'The exchange rate note can be read: {pair}. It can be applied to the exchange rates (the left currency moves).', { pair }),
    ' ', btn, ' ', status);
}

const sizeText = (bytes) => t('Alındıktan sonra kart boyutu sınırı aşar ({kb} KB; en çok {max} KB). Daha az satır alın.',
  'After the import the country status would exceed the size limit ({kb} KB; at most {max} KB). Import fewer rows.',
  { kb: Math.ceil(bytes / 1024), max: Math.round(GOV_BYTES_MAX / 1024) });
const unchangedText = (m) => (m && m.kept.length ? t('Kartta değişecek bir şey yok: okunamayan değerler alınmadı.', 'Nothing in the country status would change: the values that could not be read were not imported.') : t('Kartta değişecek bir şey yok: dosyadaki değerler kartta zaten var.', 'Nothing in the country status would change: the values in the file are already there.'));

// Onay: kartin o anki hali ile birlestirilip tek gov:update. false: pencere acik kalir
async function confirmImport(s) {
  if (!s.res || !hasData(s.res)) {
    setError(s, t('Önce bir dosya seçin ya da tablo yapıştırıp "Önizle"ye basın.', 'First choose a file, or paste a table and press "Preview".'), s.file);
    return false;
  }
  const card = store.rawGov(s.owner);
  const merged = mergeImport(card, s.res.patch, s.mode, s.owner);
  if (merged.tooLarge) { setError(s, sizeText(merged.bytes)); return false; }
  const parts = Object.keys(merged.patch);
  if (!parts.length) { setError(s, unchangedText(merged)); return false; }
  try {
    await op('gov:update', { id: s.owner, patch: merged.patch, import: true, ...(card && card.model ? { imported: merged.fields } : {}) }); // SPEC-v37 3.4: toplu alma egilim (prev) yazmaz
  } catch (e) {
    setError(s, errorMessage(e));
    return false;
  }
  toast(parts.length === 1
    ? t('Excel\'den alındı: kartın 1 bölümü güncellendi. Ctrl+Z ile geri alınır.', 'Imported from Excel: 1 part of the country status was updated. Ctrl+Z undoes it.')
    : t('Excel\'den alındı: kartın {n} bölümü güncellendi. Ctrl+Z ile geri alınır.', 'Imported from Excel: {n} parts of the country status were updated. Ctrl+Z undoes it.', { n: parts.length }), 'ok', 6000);
  return merged.patch;
}
