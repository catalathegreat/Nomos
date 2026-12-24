// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 C: "Kronoloji indir (.html)" menu kaydi ve penceresi.
// - Satir hesap menusunun Dosya grubunda (registerAccountMenuRows('file', ...), U-17); yalniz Kriz Masasi ve taraf
//   gozu/sunum/onizleme disinda (info.admin && !info.viewing); baglanti yokken pasif ve nedeni yazar.
// - Pencere her acilista "yalnız herkese açık" kipiyle baslar; kip tarayicida SAKLANMAZ (K-14). Yalniz gorsel kutusu
//   (zm-chronicle-media) ve baslik dili (zm-chronicle-lang) kisiye ozel kolaylik olarak saklanir (try/catch).
// - Dosya sunucuda uretilir (server/chronicle.js); istemcide suzgec yok. Jeton yalniz Authorization basligindadir.
// - Yanit tam bitmeden (sonunda </html> yoksa) dosya kaydedilmez: yarida kesilen akis "tamam" sayilmaz.
// Init islevi her durumda hata atmamali (MODULES sozlesmesi). Stiller public/css/chronicle.css (.zm-chron-*).
import { registerAccountMenuRows } from './account-menu.js';
import { t, getLang, errorText } from '/shared/i18n.js';
import * as ui from './ui.js';
import { loadAuth } from './api.js';

export const LS_MEDIA = 'zm-chronicle-media';
export const LS_LANG = 'zm-chronicle-lang';
const END = '</html>';

let store = null;
let busy = false;
let registered = false;

const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* depolama kapali */ } };

export const isBusy = () => busy;

// Menu satiri. info = { admin, viewing, presenting, connected }
export function chronicleRows(info) {
  if (!info || !info.admin || info.viewing) return [];
  const offline = !info.connected;
  return [{
    label: t('Kronoloji indir (.html)…', 'Download chronicle (.html)…'),
    icon: 'download',
    disabled: offline || busy,
    title: offline
      ? t('Bağlantı yokken kronoloji hazırlanamaz', 'The chronicle cannot be prepared while offline')
      : (busy ? t('Kronoloji hazırlanıyor…', 'Preparing the chronicle…')
        : t('Bültenler, anlaşmalar, sınır değişiklikleri, seçimler, kayıt noktaları ve çatışma özetleri zaman sırasıyla tek bir HTML dosyasında.',
          'Bulletins, agreements, border changes, elections, save points and battle summaries in time order in a single HTML file.')),
    onClick: () => setTimeout(() => { openChronicleDialog(); }, 0),
  }];
}

export function chronicleUrl(sid, { scope, media, lang, tz } = {}) {
  const q = new URLSearchParams();
  q.set('scope', scope === 'all' ? 'all' : 'public');
  q.set('media', media === false ? '0' : '1');
  q.set('lang', lang === 'en' ? 'en' : 'tr');
  if (typeof tz === 'string' && tz) q.set('tz', tz);
  return `/api/sessions/${encodeURIComponent(sid)}/chronicle?${q.toString()}`;
}

export const isCompleteChronicle = (text) => typeof text === 'string' && text.trimEnd().endsWith(END);

// Content-Disposition'dan ad (RFC 5987 UTF-8 adi once); yoksa yedek
export function fileNameFrom(header, fallback) {
  const h = String(header || '');
  const star = /filename\*=UTF-8''([^;]+)/i.exec(h);
  if (star) { try { return decodeURIComponent(star[1].trim()); } catch { /* ASCII ada dus */ } }
  const plain = /filename="([^"]+)"/i.exec(h);
  return plain ? plain[1] : fallback;
}

function localZone() {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; }
}

function defaultEnv() {
  return {
    fetch: (...a) => globalThis.fetch(...a),
    token: () => loadAuth()?.token || '',
    sid: () => (store && store.raw && store.raw.session ? store.raw.session.id : ''),
    download: (name, blob) => ui.download(name, blob, 'text/html'),
    toast: (msg, kind, ms) => ui.toast(msg, kind, ms),
    tz: localZone,
  };
}

// Indirir. Doner: { ok: true, name } | { ok: false, error } | { skipped: true } (is suruyor)
export async function downloadChronicle(opts, env = defaultEnv()) {
  if (busy) return { skipped: true };
  busy = true;
  let preparing = null;
  try {
    const token = env.token();
    const url = chronicleUrl(env.sid(), { ...opts, tz: env.tz() });
    preparing = env.toast(t('Kronoloji hazırlanıyor…', 'Preparing the chronicle…'), 'info');
    let res;
    try {
      res = await env.fetch(url, { headers: token ? { Authorization: `Bearer ${token}`, Accept: 'text/html' } : { Accept: 'text/html' }, cache: 'no-store' });
    } catch {
      const msg = t('Kronoloji indirilemedi: sunucuya ulaşılamadı', 'The chronicle could not be downloaded: the server could not be reached');
      env.toast(msg, 'error', 6000);
      return { ok: false, error: msg };
    }
    if (!res.ok) {
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      const why = data && data.error ? errorText(data) : t(`Sunucu hatası (${res.status})`, `Server error (${res.status})`);
      const msg = t(`Kronoloji indirilemedi: ${why}`, `The chronicle could not be downloaded: ${why}`);
      env.toast(msg, 'error', 6000);
      return { ok: false, error: msg, status: res.status };
    }
    let text = null;
    try { text = await res.text(); } catch { text = null; }
    if (!isCompleteChronicle(text)) {
      const msg = t('Kronoloji yarıda kesildi; yeniden deneyin.', 'The chronicle was cut off; try again.');
      env.toast(msg, 'error', 6000);
      return { ok: false, error: msg };
    }
    const fallback = `kronoloji-${opts && opts.scope === 'all' ? 'kriz-masasi-arsivi' : 'herkese-acik'}.html`;
    const name = fileNameFrom(res.headers && typeof res.headers.get === 'function' ? res.headers.get('content-disposition') : '', fallback);
    env.download(name, new Blob([text], { type: 'text/html' }));
    // v17 duzeltme R3-10: tanimli 'ok' turu (onay simgesi); "hazirlaniyor" bildirimi is bitince kalkar
    env.toast(t('Kronoloji indirildi.', 'Chronicle downloaded.'), 'ok');
    return { ok: true, name };
  } finally {
    busy = false;
    if (preparing && typeof preparing.remove === 'function') preparing.remove();
  }
}

// Pencere govdesi. Doner: { body, read() -> { scope, media, lang }, warn, inputs }
export function chronicleBody() {
  const el = ui.el;
  const name = 'zm-chron-scope';
  const pub = el('input', { type: 'radio', name, value: 'public', checked: true });
  const all = el('input', { type: 'radio', name, value: 'all' });
  const warn = el('p.zm-chron-warn', { role: 'status', hidden: true },
    el('strong', {}, t('Gizli içerik var.', 'Contains hidden content.')), ' ',
    t('Bu dosya Sadece Kriz Masasına ya da seçili taraflara açık bültenleri, kayıt noktası adlarını ve çatışma sonuçlarını içerir. Delegelere vermeyin.',
      'This file contains bulletins open only to the Crisis Staff or to selected parties, save point names and battle results. Do not give it to delegates.'));
  const sync = () => { warn.hidden = !all.checked; };
  pub.addEventListener('change', sync);
  all.addEventListener('change', sync);
  const media = el('input', { type: 'checkbox', checked: lsGet(LS_MEDIA) !== '0' });
  const stored = lsGet(LS_LANG);
  const lang = el('select', {}, el('option', { value: 'tr' }, 'Türkçe'), el('option', { value: 'en' }, 'English'));
  lang.value = stored === 'en' || stored === 'tr' ? stored : (getLang() === 'en' ? 'en' : 'tr');
  const body = el('div.stack.zm-chron-dialog', {},
    el('fieldset.zm-chron-scope', {},
      el('legend', {}, t('Kime verilecek?', 'Who is it for?')),
      el('label.zm-chron-option', {}, pub, el('span', {}, t('Yalnız herkese açık olanlar (delegelere verilebilir)', 'Public content only (can be given to delegates)'))),
      el('label.zm-chron-option', {}, all, el('span', {}, t('Kriz Masası arşivi (gizli içerik var, delegelere vermeyin)', 'Crisis Staff archive (contains hidden content, do not give to delegates)'))),
      warn),
    el('label.zm-chron-option', {}, media, el('span', {}, t('Görselleri dahil et', 'Include images'))),
    el('p.muted.small.zm-chron-note', {}, t('Görseller küçük boyutta eklenir; konum ve cihaz bilgisi silinir. Temizlenemeyen görsel dosyaya konmaz.',
      'Images are added at a small size; location and device data are removed. Images that cannot be cleaned are left out.')),
    el('label.zm-chron-lang', {}, el('span', {}, t('Başlıkların dili', 'Language of the headings')), lang),
    el('p.muted.small', {}, t('Bültenler, anlaşmalar, sınır değişiklikleri, seçimler, kayıt noktaları ve çatışma özetleri zaman sırasıyla tek bir HTML dosyasında. Dosya tarayıcıda açılır ve yazdırılabilir.',
      'Bulletins, agreements, border changes, elections, save points and battle summaries in time order in a single HTML file. The file opens in a browser and can be printed.')));
  // v17 duzeltme R3-11: hata pencerenin icinde de (role=alert; aria-modal pencerenin disindaki bildirim okunmayabilir)
  const error = el('div.form-error.zm-chron-error', { hidden: true });
  body.append(error);
  const read = () => ({ scope: all.checked ? 'all' : 'public', media: !!media.checked, lang: lang.value === 'en' ? 'en' : 'tr' });
  return { body, read, warn, error, inputs: { pub, all, media, lang } };
}

let dialogOpen = false;
export async function openChronicleDialog(env) {
  if (dialogOpen || busy) return null;
  if (store && !store.connected) {
    ui.toast(t('Bağlantı yokken kronoloji hazırlanamaz', 'The chronicle cannot be prepared while offline'), 'info');
    return null;
  }
  const { body, read, error } = chronicleBody();
  dialogOpen = true;
  try {
    return await ui.modal({
      title: t('Kronoloji indir', 'Download chronicle'),
      body,
      autoFocusInput: false,
      extraClass: 'zm-chron-modal',
      actions: [
        { label: t('Vazgeç', 'Cancel'), value: null },
        {
          label: t('İndir', 'Download'), kind: 'primary',
          onClick: async () => {
            const choice = read();
            // K-14: kip saklanmaz; yalniz gorsel ve dil tercihi
            lsSet(LS_MEDIA, choice.media ? '1' : '0');
            lsSet(LS_LANG, choice.lang);
            ui.showFieldError(error, '');
            const r = await downloadChronicle(choice, env || defaultEnv());
            if (!r.ok && r.error) ui.showFieldError(error, r.error);
            return r.ok ? choice : false;
          },
        },
      ],
    });
  } finally {
    dialogOpen = false;
  }
}

export function initChronicle(c) {
  if (!c || !c.store) return;
  store = c.store;
  if (registered) return;
  registered = true;
  registerAccountMenuRows('file', (info) => chronicleRows(info));
}
