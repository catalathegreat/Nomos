// Zorby Map: kurgusal Model BM kriz haritasi. Hesap menusu (v19 ile public/js/main.js'ten tasindi): disa aktarma,
// ikon onbellegi, komiteyi arsivle/sil, kisayol listesi. Zararsiz kod.
import { store } from './store.js';
import { op, loadAuth } from './api.js';
import * as ui from './ui.js';
import { popupMenu, svgIcon, openBasemapSettings } from './map.js';
import { t, pick, getLang, errorText } from '/shared/i18n.js';
import { accountMenuRows, onAccountMenuRowsChange, menuReopener } from './account-menu.js';
import { partyBadge, deskBadge } from './idbadge.js';
import { el, clear, toast, $, ctx, isTiny, roleLabel, getTheme, applyTheme, changeLang } from './main-common.js';
import { logout, PREVIEW_PRINT_REASON, startPresenting, openWhoAmI } from './main-app.js';
import { field, errMessage } from './main-landing.js';
import { modLabel, singleKeysOn } from './modkey.js';

let prefetchRunning = false;

// ---------------------------------------------------------------- hesap menusu

function slug(s) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'c', Ğ: 'g', İ: 'i', Ö: 'o', Ş: 's', Ü: 'u' };
  return String(s || 'zorby-map').replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'zorby-map';
}

function stamp() {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

// Geometrisi degismemis ulke degisiklikleri (ad, renk) de disa aktarilsin: ozgun sinir countries.js'ten gelir
async function exportOpts() {
  try {
    const c = await import('./countries.js');
    return { countryGeometry: (code) => c.effectiveCountryGeometry(code) };
  } catch {
    return {};
  }
}

async function withKml(fn) {
  try {
    const mod = await import('./io/kml.js');
    await fn(mod);
  } catch (e) {
    console.error(e);
    toast(t('İşlem başarısız: {m}', 'The action failed: {m}', { m: errMessage(e) }), 'error', 6000);
  }
}

// Admin: My Maps ikon gliflerinin hepsini sunucu onbellegine al (docs/SPEC-v2.md C2)
async function prefetchIcons() {
  if (prefetchRunning) {
    toast(t('İkon indirme zaten sürüyor.', 'The icon download is already running.'), 'info');
    return;
  }
  const auth = loadAuth();
  if (!auth || !auth.token) {
    toast(t('Oturum bilgisi bulunamadı; yeniden giriş yapın.', 'No sign-in found; please sign in again.'), 'error');
    return;
  }
  prefetchRunning = true;
  toast(t('Tüm ikonlar indiriliyor; bu birkaç dakika sürebilir…', 'Downloading all icons; this may take a few minutes…'), 'info', 6000);
  try {
    const res = await fetch('/api/mymaps/prefetch', {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', Authorization: `Bearer ${auth.token}` },
      body: '{}',
    });
    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) throw new Error(data && data.error ? errorText(data) : t(`Sunucu hatası (${res.status})`, `Server error (${res.status})`));
    const total = Number(data && data.total) || 0;
    const cached = Number(data && data.cached) || 0;
    const failedCount = Number(data && data.failed) || 0;
    if (failedCount) {
      toast(t('{cached}/{total} ikon çevrimdışı kullanıma hazır, {failed} ikon indirilemedi (internet bağlantısını kontrol edip yeniden deneyin).',
        '{cached}/{total} icons are ready for offline use, {failed} could not be downloaded (check the internet connection and try again).',
        { cached, total, failed: failedCount }), 'warn', 9000);
    } else {
      toast(t('{cached}/{total} ikon çevrimdışı kullanıma hazır.', '{cached}/{total} icons are ready for offline use.', { cached, total }), 'ok', 7000);
    }
  } catch (e) {
    toast(t('İkonlar indirilemedi: {m}', 'The icons could not be downloaded: {m}', { m: errMessage(e) }), 'error', 8000);
  } finally {
    prefetchRunning = false;
  }
}

export async function exportProject() {
  try {
    const mod = await import('./io/project.js');
    await mod.exportProjectDialog(ctx);
  } catch (e) {
    console.error(e);
    toast(t('Proje dışa aktarılamadı: {m}', 'The project could not be exported: {m}', { m: errMessage(e) }), 'error', 6000);
  }
}

// v12 duzeltme A3: gorsel yedegini yukleme menude kendi satiri (eskiden yalniz "Proje dosyasini indir" penceresindeydi)
async function restoreMediaBackup() {
  try {
    const mod = await import('./io/project.js');
    await mod.restoreMediaDialog(ctx);
  } catch (e) {
    console.error(e);
    toast(t('Görsel yedeği yüklenemedi: {m}', 'The image backup could not be uploaded: {m}', { m: errMessage(e) }), 'error', 6000);
  }
}

// ---------------------------------------------------------------- komiteyi arsivle / sil (SPEC-v7 2)

export function sessionNameText() {
  const s = store.raw.session;
  return s ? (pick(s, 'name') || s.name || s.nameEn || '') : '';
}

// Basarida sunucu herkesin baglantisini 'kicked' ile kapatir; kabuk o olayla giris ekranina doner
async function archiveSession() {
  const name = sessionNameText();
  const ok = await ui.confirmBox(
    t('"{name}" arşive taşınsın mı? Haritadaki herkesin bağlantısı kapanır ve katılım kodu çalışmaz. Komite silinmez: giriş ekranındaki "Arşivdeki komiteyi aç" ile kodu ve Kriz Masası bilgileriyle geri getirebilirsiniz.',
      'Move "{name}" to the archive? Everyone on the map is disconnected and the join code stops working. The committee is not deleted: you can bring it back with its code and the Crisis Staff details using "Open an archived committee" on the start screen.', { name }),
    { okLabel: t('Arşivle', 'Archive') });
  if (!ok) return;
  try {
    await op('session:archive', {});
    toast(t('Komite arşivlendi', 'The committee was archived'), 'ok', 5000);
  } catch (e) {
    toast(t('Komite arşivlenemedi: {m}', 'The committee could not be archived: {m}', { m: errMessage(e) }), 'error', 8000);
  }
}

async function deleteSession() {
  const s = store.raw.session;
  if (!s) return;
  const names = [s.name, s.nameEn].filter(Boolean);
  const shown = sessionNameText();
  const input = el('input.input', { autocomplete: 'off', spellcheck: 'false', maxlength: 200 });
  const body = el('div.stack.danger-confirm', {},
    el('p', {}, t('"{name}" komitesi silinecek. Bu işlem uygulamadan geri alınamaz: harita, taraflar, kayıt noktaları ve otomatik yedekler komite listesinden kalkar ve herkesin bağlantısı kapanır.',
      'The committee "{name}" will be deleted. This cannot be undone from the app: the map, parties, save points and automatic backups leave the committee list and everyone is disconnected.', { name: shown })),
    el('p.muted.small', {}, t('Sunucu dosyaları hemen yok etmez: sunucunun veri klasöründeki trash klasörüne (data/trash) taşır. Sunucuyu çalıştıran kişi oradan elle kurtarabilir.',
      'The server does not destroy the files right away: it moves them to the trash folder in its data folder (data/trash). The person running the server can recover them by hand from there.')),
    field(t('Onaylamak için komitenin adını aynen yazın: {name}', 'To confirm, type the committee name exactly: {name}', { name: shown }), input));
  const res = await ui.modal({
    title: t('Komiteyi sil', 'Delete the committee'),
    body,
    onOpen: () => setTimeout(() => input.focus(), 30),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Kalıcı olarak sil', 'Delete permanently'),
        kind: 'danger',
        onClick: async () => {
          const v = input.value;
          if (!names.includes(v)) {
            toast(t('Ad eşleşmiyor; komitenin adını aynen yazın.', 'The name does not match; type the committee name exactly.'), 'error', 5000);
            input.focus();
            return false;
          }
          try {
            return await op('session:delete', { confirm: v });
          } catch (e) {
            toast(t('Komite silinemedi: {m}', 'The committee could not be deleted: {m}', { m: errMessage(e) }), 'error', 8000);
            return false;
          }
        },
      },
    ],
  });
  if (res && res.deleted) {
    toast(t('Komite silindi. Dosyalar sunucunun veri klasöründe: {dir}', 'The committee was deleted. Files in the server\'s data folder: {dir}', { dir: res.dir || 'trash' }), 'ok', 8000);
  }
}

// ---------------------------------------------------------------- kisayol listesi (gelistirme plani 10)
// Liste draw.js'in shortcutList()'inden gelir (iki dilli, tek kaynak). "?" tusu ya da hesap menusu acar.
// Kriz Masasi butun satirlari ve "Kimler" sutununu gorur (delegenin neyi kullanabildigini bilsin); digerleri
// yalniz kendi kullanabildiklerini gorur.

function shortcutUsable(level) {
  if (level === 'all') return true;
  if (level === 'author') return store.canAuthor();
  if (level === 'admin') return store.isAdmin() && !store.isViewingAs();
  return false;
}

// keys: [[tus, ...], ...]; secenekler "/" ile ayrilir, dizinin ogeleri tek tustur ("+" tusu da dogru yazilir)
function keyChips(keys, keyParts) {
  const out = [];
  keys.forEach((combo, n) => {
    if (n) out.push(el('span.kbd-plus', { 'aria-hidden': 'true' }, '/'));
    // birlesim tek parca kalir: dar sutunda "Ctrl + Shift +" ile "Z" ayri satira dusmez
    const parts = [];
    keyParts(combo).forEach((part, i) => {
      if (i) parts.push(el('span.kbd-plus', { 'aria-hidden': 'true' }, '+'));
      parts.push(el('kbd.kbd', {}, part));
    });
    out.push(el('span.kbd-combo', {}, ...parts));
  });
  return el('span.kbd-keys', {}, ...out);
}

// SPEC-v25 8.8: aramali, baslikli liste; satirlar tek tablodan (shortcuts.js). Doner: { node, search }
function shortcutsBody(rows, K, full) {
  const search = el('input.input.shortcut-search', {
    type: 'search', placeholder: t('Kısayol ya da tuş ara', 'Search an action or a key'), 'aria-label': t('Kısayol ara', 'Search shortcuts'),
  });
  const single = el('input', { type: 'checkbox', onchange: () => K.setSingleKeys(single.checked) });
  single.checked = K.singleKeysOn();
  const list = el('div.shortcut-groups');
  const empty = el('p.empty', { hidden: true, role: 'status' }, t('Aramayla eşleşen kısayol yok.', 'No shortcut matches the search.'));
  const section = (g, part) => el('section.shortcut-group', {},
    el('h4', {}, g.label),
    el('div.table-wrap', {}, el('table.shortcut-table', {},
      el('thead', {}, el('tr', {},
        el('th', { scope: 'col' }, t('Tuş', 'Key')),
        el('th', { scope: 'col' }, t('İşlem', 'Action')),
        full ? el('th', { scope: 'col' }, t('Kimler', 'Who')) : null)),
      el('tbody', {}, part.map((r) => el(`tr${r.usable ? '' : '.off'}`, {},
        el('td.shortcut-keys', {}, keyChips(r.keys, K.keyParts)),
        el('td', {}, r.label, r.note ? el('span.muted.small', {}, ` (${r.note})`) : null),
        full ? el('td.muted', {}, r.levelLabel || '') : null))))));
  const paint = () => {
    const found = rows.filter((r) => K.shortcutMatches(r, search.value));
    clear(list);
    for (const g of K.GROUPS) {
      const part = found.filter((r) => r.group === g.key);
      if (part.length) list.append(section(g, part));
    }
    empty.hidden = found.length > 0;
  };
  search.addEventListener('input', paint);
  paint();
  const node = el('div.stack.shortcuts', {},
    el('label.check.shortcut-single', {}, single, el('span', {}, t('Tek tuşlu kısayollar', 'Single-key shortcuts'),
      el('span.muted.small', {}, ` ${t('Kapalıyken harf, rakam, / + - ? ve okla kaydırma çalışmaz; Ctrl, Esc ve Delete çalışır.', 'When off, letters, digits, / + - ? and nudging with arrows do not work; Ctrl, Esc and Delete do.')}`))),
    search, list, empty,
    el('p.muted.small', {}, t('Harf kısayolları Türkçe klavyede de aynı harfle çalışır. Bir metin kutusuna yazarken kısayollar devre dışıdır.',
      'Letter shortcuts use the same letter on any keyboard layout. Shortcuts are off while you type in a text box.')));
  return { node, search };
}

let shortcutsOpen = false;

async function openShortcuts() {
  if (shortcutsOpen) return;
  shortcutsOpen = true;
  try {
    let rows = [];
    let K = null;
    try {
      const m = await import('./draw.js');
      K = await import('./shortcuts.js');
      rows = typeof m.shortcutList === 'function' ? m.shortcutList() : [];
    } catch (e) {
      console.error('[main] kisayol listesi alinamadi', e);
    }
    const full = store.isAdmin() && !store.isViewingAs();
    const list = rows.filter((row) => full || shortcutUsable(row.level));
    const body = list.length ? shortcutsBody(list, K, full) : { node: el('div.empty', {}, t('Kısayol listesi yüklenemedi.', 'The shortcut list could not be loaded.')) };
    await ui.modal({
      title: t('Klavye kısayolları', 'Keyboard shortcuts'), body: body.node, wide: true, actions: [{ label: t('Kapat', 'Close'), value: null }],
      autoFocusInput: false, // 8.8: ilk odak arama kutusunda
      onOpen: () => setTimeout(() => { if (body.search) body.search.focus(); }, 30),
    });
  } finally {
    shortcutsOpen = false;
  }
}

function isTypingTarget(target) {
  return !!(target && target.closest && target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]'));
}

export function installShortcutKey() {
  document.addEventListener('keydown', (e) => {
    if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || e.isComposing) return;
    if ($('#screen-app').hidden || isTypingTarget(e.target)) return;
    if (document.querySelector('.modal-backdrop')) return;
    // SPEC-v25 8.2a, 8.3: menude ve tek tuslu kisayollar kapaliyken olu (liste hesap menusunden hep acilir)
    if (!singleKeysOn() || (e.target.closest && e.target.closest('.menu-pop, .zm-cmenu, [role=menu], [role=listbox]'))) return;
    e.preventDefault();
    openShortcuts();
  });
}

// v23: acik hesap menusu; tembel yuklenen bir kol satir kaydedince (sablon, kronoloji, bildirim) menu kapatilip yeni
// satirlarla yeniden acilir. Yalniz menu acikken (dugumu belgedeyken); kapali menu bir sonraki acilista zaten gunceldir.
// Yeniden acma hep son cizilen dugmenin acicisiyla (account-menu.js menuReopener; renderUserMenu dugmeyi yeniden cizer).
const userMenu = menuReopener();
onAccountMenuRowsChange(() => { userMenu.refresh(); });

// Hesabin rozeti: Kriz Masasi notr murekkep, oteki roller kendi rengi ve adinin iki harfi (yalniz kendi kaydindan)
function meBadge(me) {
  return me.role === 'admin' ? deskBadge() : partyBadge(pick(me, 'displayName') || me.username, me.color);
}

// v24: hesap menusunde seyrek dosya satirlari kapali grupta (19 satir yerine 13). Acik olup olmadigi menu yeniden
// acilinca (onAccountMenuRowsChange) korunur, sayfa yenilenince kapali gelir.
// SPEC-v28 4: baslikli dort grup (Gorunum, Dosya, Komite, Yardim), her grupta en cok 6 ust satir; seyrek satirlar adi ne
// actigini soyleyen tek duzey alt menude ("Ice / disa aktar", "Arsivle / sil"). Hicbir satir silinmez.
let fileMoreOpen = false;
const FILE_MORE_MIN = 4; // bundan az satir varsa (delege, gozlemci) gruplanmaz
function fileGroup(list) {
  const rows = list.filter(Boolean);
  if (rows.length < FILE_MORE_MIN) return rows;
  return [{
    more: t('İçe / dışa aktar', 'Import / export'), items: rows, open: fileMoreOpen,
    onToggle: (on) => { fileMoreOpen = on; },
  }];
}
let endMoreOpen = false;
function endGroup(list) {
  const rows = list.filter(Boolean);
  if (!rows.length) return [];
  return [{
    more: t('Arşivle / sil', 'Archive / delete'), items: rows, open: endMoreOpen,
    onToggle: (on) => { endMoreOpen = on; },
  }];
}

// Hesap dugmesi yeniden cizimde KORUNUR (v33 sonrasi duzeltme, Firefox duman s10/s11): updateTopbar girisin hemen
// ardindan dugmeyi yeniden ciziyordu; fare basili iken dugme degisince tarayici click'i gondermiyor, menu hic acilmiyordu
// (kullanici da tikini kaybedebilirdi). Dugme ayni dugum kalir; icerigi yalniz degisince (ad, kullanici adi, rol, renk,
// dil) yenilenir; tik her zaman son cizimin acicisini cagirir (userMenu.open).
let userBtn = null;
export function renderUserMenu() {
  const box = $('#user-menu');
  const me = store.raw.me;
  if (!me) { clear(box); userBtn = null; return; }
  const fresh = !userBtn || userBtn.parentNode !== box;
  const btn = fresh ? el('button.btn.tb.user-btn', { type: 'button', 'aria-haspopup': 'menu' }) : userBtn;
  btn.title = t('Hesap ve dosya işlemleri', 'Account and file actions');
  btn.setAttribute('aria-label', t('Hesap menüsü', 'Account menu'));
  const sig = JSON.stringify([me.role, pick(me, 'displayName'), me.username, me.color, getLang()]);
  if (btn.dataset.sig !== sig) {
    btn.dataset.sig = sig;
    btn.replaceChildren(
      meBadge(me), // v24: renkli nokta yerine rozet; Kriz Masasi notr (KM / CS)
      // ikinci satir kullanici adi (SPEC-v10 karar 3, BM-25): "Kriz Masası (Admin)" tekrari yerine @kullanici_adi
      el('span.user-text', {},
        el('span.tb-label.user-name', {}, pick(me, 'displayName') || me.username),
        el('span.user-role', { title: roleLabel(me.role) }, `@${me.username}`)),
      svgIcon('caretDown', 'caret'));
  }
  const openUserMenu = () => {
    const admin = store.isAdmin();
    const author = store.canAuthor();
    const base = slug(store.raw.session && pick(store.raw.session, 'name'));
    const viewing = store.isOtherEye() ? t(' (görüntülenen taraf)', ' (viewed party)') : '';
    const previewing = store.isPreviewing(); // SPEC-v17 K-10: onizlemede yazdirma pasif, nedeni yazili
    // telefonda tema ve dil ust bardan buraya tasinir (M Y3)
    const tiny = isTiny();
    const dark = getTheme() === 'dark';
    // baslikli gruplar (SPEC-v10 BM-21): Gorunum, Dosya (My Maps uyumlu), Komite; Cikis yap notr ve en altta
    const committee = admin && !store.isViewingAs();
    // SPEC-v17 2.2: kollarin kayitli satirlari (account-menu.js); kayit yokken menu bugunku gibidir
    const rowInfo = { admin, viewing: store.isViewingAs(), presenting: store.isPresenting(), connected: !!store.connected };
    const mapFileRows = [
      author && admin && { // sunucu yalniz Kriz Masasindan alir (v49 D-4)
        label: t('KML / GeoJSON içe aktar…', 'Import KML / GeoJSON…'), icon: 'upload',
        onClick: () => withKml((m) => m.importFileDialog(ctx)),
      },
      {
        label: t('KML olarak indir', 'Download as KML') + viewing, icon: 'download',
        onClick: () => withKml(async (m) => ui.download(`${base}-${stamp()}.kml`, m.toKML(store.view(), await exportOpts()), 'application/vnd.google-earth.kml+xml')),
      },
      {
        label: t('GeoJSON olarak indir', 'Download as GeoJSON') + viewing, icon: 'download',
        onClick: () => withKml(async (m) => {
          const fc = m.toGeoJSON(store.view(), await exportOpts());
          ui.download(`${base}-${stamp()}.geojson`, typeof fc === 'string' ? fc : JSON.stringify(fc, null, 1), 'application/geo+json');
        }),
      },
    ];
    const staffFileRows = [
      admin && !store.isViewingAs() && {
        label: t('Görsel yedeğini yükle (.zip)…', 'Upload image backup (.zip)…'), icon: 'upload',
        title: t('Proje dosyasıyla birlikte indirilen bülten görsellerini bu komiteye geri yükler.',
          'Restores the bulletin images downloaded together with the project file into this committee.'),
        onClick: () => setTimeout(restoreMediaBackup, 0),
      },
      committee && {
        label: t('Tüm ikonları çevrimdışı indir', 'Download all icons for offline use'), icon: 'cloud', disabled: prefetchRunning,
        title: t('Google My Maps ikonlarının hepsini sunucunun önbelleğine alır; internet kesilse de ikonlar görünür.',
          'Caches every Google My Maps icon on the server so icons still show without internet.'),
        onClick: prefetchIcons,
      },
    ];
    const handle = popupMenu(btn, [
      { node: el('div.menu-who', {}, meBadge(me), el('div.menu-who-text', {},
        el('b', {}, pick(me, 'displayName') || me.username), el('span', {}, `@${me.username}`))) },
      { section: t('Görünüm', 'View'), group: true },
      // v12 duzeltme A4/G-6: telefonda ust cubukta yalniz "Geri al" oku kalir (komite adina yer); "Ileri al" burada
      committee && tiny && !store.isPresenting() && {
        label: t('İleri al', 'Redo'), icon: 'redo',
        disabled: !(store.history && Number(store.history.redo) > 0),
        onClick: () => { import('./undo.js').then((m) => m.runHistory('redo')).catch(() => {}); },
      },
      // SPEC-v17 B: tur onizlemesi acikken de sunuma gecilir (onizleme korunur; projeksiyonda oynatmanin yolu bu)
      (committee || store.isPreviewing()) && {
        label: t('Sunum kipi (projeksiyon)', 'Presentation mode (projector)'), icon: 'eye',
        title: t('Paneller ve katılım kodu gizlenir, yalnız herkese açık olanlar görünür.', 'Hides the panels and join code; shows only public content.'),
        onClick: () => setTimeout(startPresenting, 0),
      },
      // SPEC-v36 6.6: telefonda ust cubuktaki yazisiz goz dugmesi gizli (shell.css); ayni menu buradan, hesap dugmesine bagli
      tiny && admin && !store.isPresenting() && {
        label: t('Taraf gözüyle bak…', 'View as a party…'), icon: 'eye',
        onClick: () => setTimeout(() => { import('./main-topbar.js').then((m) => m.openViewAsMenu(btn)).catch(() => {}); }, 0),
      },
      tiny && {
        label: dark ? t('Açık tema', 'Light theme') : t('Koyu tema', 'Dark theme'), icon: dark ? 'sun' : 'moon',
        onClick: () => applyTheme(dark ? 'light' : 'dark'),
      },
      tiny && {
        label: getLang() === 'tr' ? 'English' : 'Türkçe', icon: 'globe', hint: getLang() === 'tr' ? 'EN' : 'TR',
        onClick: () => changeLang(getLang() === 'tr' ? 'en' : 'tr'),
      },
      ...accountMenuRows('view', rowInfo), // SPEC-v18 K4: yazi boyutu
      {
        label: t('Altlık ayarları…', 'Basemap settings…'),
        icon: 'settings', onClick: () => setTimeout(openBasemapSettings, 0),
      },
      // satir sonundaki "My Maps" ipuclari grup basligina tasindi. v24: sik kullanilan iki satir (tam yedek, yazdir)
      // gorunur, otekiler "Oteki dosya islemleri" altinda; kollarin 'file' satirlari (sablon, kronoloji) da oradadir
      { section: t('Dosya · My Maps uyumlu', 'File · My Maps compatible'), group: true },
      admin && {
        label: t('Proje dosyasını indir (.zorby)…', 'Download project file (.zorby)…'), icon: 'save', hint: t('tam yedek', 'full backup'),
        onClick: exportProject,
      },
      // SPEC-v14 6: herkes yazdirir (delege, gozlemci, Kriz Masasi); gorunen ne ise o basilir. Baglanti yokken de acik.
      {
        label: t('Haritayı yazdır…', 'Print the map…') + viewing, icon: 'print', hint: `${modLabel()}P`,
        disabled: previewing, title: previewing ? PREVIEW_PRINT_REASON() : undefined,
        onClick: () => setTimeout(() => { import('./printmap.js').then((m) => m.openPrintDialog()).catch(() => {}); }, 0),
      },
      previewing && { note: PREVIEW_PRINT_REASON() },
      ...fileGroup([...mapFileRows, ...accountMenuRows('file', rowInfo), ...staffFileRows]), // SPEC-v17 A, C
      committee && { section: t('Komite', 'Committee'), group: true },
      // SPEC-v14 2.4: geri sayim kutusu (telefonda ust cubukta yonga yok, kutuya buradan ulasilir); panel sessionclock.js'te
      // SPEC-v15 3: tur sonu penceresi (turu kaydet, tarihi ilerlet, ozeti bulten kutusuna koy); pencere roundend.js'te
      committee && {
        label: t('Tarihi ilerlet…', 'Advance the date…'), icon: 'roundEnd',
        onClick: () => setTimeout(() => { import('./roundend.js').then((m) => m.openRoundEnd && m.openRoundEnd()).catch(() => {}); }, 0),
      },
      committee && {
        label: t('Geri sayım…', 'Countdown…'), icon: 'clock',
        onClick: () => setTimeout(() => { import('./sessionclock.js').then((m) => m.openTimerPanel && m.openTimerPanel()).catch(() => {}); }, 0),
      },
      ...accountMenuRows('committee', rowInfo), // SPEC-v17
      // SPEC-v7 2: komiteyi arsivle / sil (yalniz Kriz Masasi, taraf gozuyle bakarken degil); SPEC-v28 4: alt menude
      ...endGroup([admin && !store.isViewingAs() && {
        label: t('Komiteyi arşivle…', 'Archive the committee…'), icon: 'file',
        title: t('Komite sunucuda kalır ama herkesin bağlantısı kapanır ve kod çalışmaz; giriş ekranından geri getirilebilir.',
          'The committee stays on the server but everyone is disconnected and the code stops working; it can be brought back from the start screen.'),
        onClick: () => setTimeout(archiveSession, 0),
      },
      admin && !store.isViewingAs() && {
        label: t('Komiteyi sil…', 'Delete the committee…'), icon: 'trash', danger: true,
        onClick: () => setTimeout(deleteSession, 0),
      }]),
      // SPEC-v28 4: Yardim; delegede ve gozlemcide "Ben kimim, ne goruyorum?" burada
      { section: t('Yardım', 'Help'), group: true },
      {
        label: t('Nasıl yapılır?', 'How do I do it?'), icon: 'bookmark', // SPEC-v44 2.5
        onClick: () => setTimeout(() => { import('./howto.js').then((m) => m.openHowTo()).catch((e) => console.error('[main] yardim acilamadi', e)); }, 0),
      },
      {
        label: t('Klavye kısayolları', 'Keyboard shortcuts'), icon: 'menu', hint: '?',
        onClick: () => setTimeout(openShortcuts, 0),
      },
      !admin && {
        label: t('Ben kimim, ne görüyorum?', 'Who am I, what can I see?'), icon: 'user',
        onClick: () => setTimeout(openWhoAmI, 0),
      },
      { sep: true },
      { label: t('Çıkış yap', 'Sign out'), icon: 'logout', onClick: logout },
    ], { align: 'right' });
    userMenu.opened(handle);
  };
  if (fresh) {
    clear(box);
    btn.addEventListener('click', () => userMenu.open());
    box.append(btn);
    userBtn = btn;
  }
  userMenu.setOpener(openUserMenu);
  // dugme yeniden cizildi (tam durum, profil ya da grup yamasi): acik menu yeni dugmeye bagli, guncel satirlarla yeniden acilir
  userMenu.refresh();
}
