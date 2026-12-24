// Proje dosyasi (.zorby) disa/ice aktarma. Istege bagli AES-GCM 256 sifreleme (WebCrypto).
// SPEC-v7 1.3: sunucu kriz turlarini ayri dosyalarda tutar ama proje dosyasina eskisi gibi icerikleriyle (snapshots[].data)
// koyar; bu bicim eski surumle de acilir. Ice aktarmada sunucu icerikleri yine ayri dosyalara yazar.
// Anahtar: PBKDF2-SHA256, 310000 tur, rastgele 16 baytlik salt; 12 baytlik rastgele IV.
import { api, loadAuth } from '../api.js';
import * as ui from '../ui.js';
import { t, pick, errorText } from '/shared/i18n.js';
import { fetchServerInfo } from '../shell.js';

export const PROJECT_FORMAT = 'zorby-map-project';
export const PROJECT_VERSION = 1;
const KDF_ITERATIONS = 310000;
const MAX_FILE_BYTES = 60 * 1024 * 1024;

// Hata + makinece okunur kod (mesaj dile gore degisir, kod degismez)
function codedError(tr, en, code) {
  const e = new Error(t(tr, en));
  if (code) e.code = code;
  return e;
}

const subtle = () => {
  const c = globalThis.crypto;
  if (!c || !c.subtle) {
    throw codedError('Tarayıcı şifreleme desteği yok (güvenli bağlantı gerekli: https ya da localhost)',
      'The browser has no encryption support (a secure connection is required: https or localhost)', 'NO_CRYPTO');
  }
  return c.subtle;
};

// ---------------------------------------------------------------- base64

export function bytesToBase64(bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < u8.length; i += CHUNK) bin += String.fromCharCode.apply(null, u8.subarray(i, i + CHUNK));
  return btoa(bin);
}

export function base64ToBytes(b64) {
  const bin = atob(String(b64 || '').replace(/\s+/g, ''));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

// ---------------------------------------------------------------- sifreleme

async function deriveKey(pass, salt, iterations) {
  const base = await subtle().importKey('raw', new TextEncoder().encode(String(pass)), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

// obj -> { format, version, encrypted: true, kdf, cipher, salt, iv, data } (base64 alanlar).
// Acik metin baslikta oturuma ait hicbir bilgi (ad dahil) yoktur.
export async function encryptProject(obj, pass) {
  if (!pass) throw codedError('Şifre boş olamaz', 'The password cannot be empty', 'EMPTY_PASSWORD');
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(pass, salt, KDF_ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(obj));
  const enc = await subtle().encrypt({ name: 'AES-GCM', iv }, key, plain);
  return {
    format: PROJECT_FORMAT,
    version: PROJECT_VERSION,
    encrypted: true,
    // Oturum adi bilerek baslikta YOK: ad da bilgi sizdirir, yalniz sifreli icerikte durur (D-05).
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: KDF_ITERATIONS },
    cipher: 'AES-GCM-256',
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(enc)),
  };
}

async function readAsText(file) {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result || ''));
    fr.onerror = () => reject(codedError('Dosya okunamadı', 'The file could not be read', 'READ_FAILED'));
    fr.readAsText(file);
  });
}

// file: File/Blob, JSON metni ya da ayristirilmis nesne. Sifresizse oldugu gibi doner.
export async function readProjectFile(file) {
  if (file && typeof file === 'object' && !(typeof Blob !== 'undefined' && file instanceof Blob)) return file;
  const text = typeof file === 'string' ? file : await readAsText(file);
  try {
    return JSON.parse(text.replace(/^﻿/, ''));
  } catch {
    throw codedError('Proje dosyası okunamadı: geçerli bir JSON değil', 'The project file could not be read: it is not valid JSON', 'BAD_JSON');
  }
}

export function isEncrypted(obj) {
  return !!(obj && obj.encrypted === true && typeof obj.data === 'string');
}

export async function decryptProject(file, pass) {
  const obj = await readProjectFile(file);
  if (!isEncrypted(obj)) return obj;
  if (obj.format && obj.format !== PROJECT_FORMAT) throw codedError('Bu dosya bir Zorby Map proje dosyası değil', 'This file is not a Zorby Map project file', 'NOT_PROJECT');
  const iterations = obj.kdf && Number.isFinite(obj.kdf.iterations) ? obj.kdf.iterations : KDF_ITERATIONS;
  if (iterations < 1000 || iterations > 10000000) throw codedError('Proje dosyası bozuk (anahtar türetme ayarı)', 'The project file is corrupt (key derivation setting)', 'CORRUPT');
  let salt; let iv; let data;
  try {
    salt = base64ToBytes(obj.salt);
    iv = base64ToBytes(obj.iv);
    data = base64ToBytes(obj.data);
  } catch {
    throw codedError('Proje dosyası bozuk', 'The project file is corrupt', 'CORRUPT');
  }
  const key = await deriveKey(pass || '', salt, iterations);
  let plain;
  try {
    plain = await subtle().decrypt({ name: 'AES-GCM', iv }, key, data);
  } catch {
    throw codedError('Şifre yanlış ya da dosya bozuk', 'Wrong password or corrupt file', 'BAD_PASSWORD');
  }
  try {
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    throw codedError('Proje dosyası çözüldü ama içeriği okunamadı', 'The project file was decrypted but its content could not be read', 'BAD_CONTENT');
  }
}

// SPEC-v17 A: sablon dosyasi. Tam proje 1'de kalir; surum 2 yalniz sablondur (K-12). Surum 2 olup template true
// olmayan dosya bugunku "daha yeni surum" hatasini alir.
export const TEMPLATE_VERSION = 2;
export function isTemplateFile(p) {
  return !!p && typeof p === 'object' && p.format === PROJECT_FORMAT && p.version === TEMPLATE_VERSION && p.template === true && p.encrypted !== true;
}

// Ice aktarmadan once kaba dogrulama (asil denetim sunucuda)
export function validateProject(p) {
  if (!p || typeof p !== 'object') throw codedError('Proje dosyası boş ya da bozuk', 'The project file is empty or corrupt', 'CORRUPT');
  if (p.format && p.format !== PROJECT_FORMAT) throw codedError('Bu dosya bir Zorby Map proje dosyası değil', 'This file is not a Zorby Map project file', 'NOT_PROJECT');
  if (!p.format && !(Array.isArray(p.profiles) && Array.isArray(p.items))) {
    if (p.type === 'FeatureCollection' || p.type === 'Feature') {
      throw codedError('Bu bir GeoJSON dosyası. Oturuma girdikten sonra sağ üstteki hesap menüsünden "İçe aktar (KML/GeoJSON)" ile ekleyin.',
        'This is a GeoJSON file. After signing in, add it with "Import (KML/GeoJSON)" in the account menu at the top right.', 'IS_GEOJSON');
    }
    throw codedError('Bu dosya bir Zorby Map proje dosyası değil', 'This file is not a Zorby Map project file', 'NOT_PROJECT');
  }
  // SPEC-v17 A: sablon dosyasi (surum 2 + template true) profil tasimaz; Kriz Masasi hesabi acarken sorulur (K-12)
  if (isTemplateFile(p)) return p;
  if (Number.isFinite(p.version) && p.version > PROJECT_VERSION) {
    throw codedError('Bu proje dosyası daha yeni bir Zorby Map sürümüyle oluşturulmuş', 'This project file was created by a newer version of Zorby Map', 'TOO_NEW');
  }
  if (!Array.isArray(p.profiles) || !p.profiles.some((x) => x && x.role === 'admin')) {
    throw codedError('Proje dosyasında Kriz Masası (admin) hesabı yok', 'The project file has no Crisis Staff (admin) account', 'NO_ADMIN');
  }
  return p;
}

export function projectStats(p) {
  const profiles = Array.isArray(p.profiles) ? p.profiles : [];
  const admins = profiles.filter((x) => x && x.role === 'admin').length;
  return {
    name: pick(p, 'name') || t('Adsız oturum', 'Untitled session'),
    profiles: profiles.length,
    admins,
    parties: profiles.length - admins, // taraf girisleri (masa hesaplari haric; v49 P-7)
    groups: Array.isArray(p.groups) ? p.groups.length : 0,
    layers: Array.isArray(p.layers) ? p.layers.length : 0,
    items: Array.isArray(p.items) ? p.items.length : 0,
    countries: p.countries && typeof p.countries === 'object' ? Object.keys(p.countries).length : 0,
    palette: Array.isArray(p.palette) ? p.palette.length : 0,
    // Yalniz icerigi olan turlar geri gelir (sunucu icerigi olmayan basligi almaz; SPEC-v7 1.3)
    snapshots: Array.isArray(p.snapshots) ? p.snapshots.filter((x) => x && x.data && typeof x.data === 'object').length : 0,
  };
}

function stamp(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
}

function safeName(s) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U' };
  return String(s || 'zorby-map').replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'zorby-map';
}

function statsGrid(st) {
  const cell = (n, lab) => ui.el('div.zm-project-stat', {}, ui.el('b', {}, String(n)), ui.el('span', {}, lab));
  return ui.el('div.zm-project-stats', {},
    cell(st.profiles, t('giriş', st.profiles === 1 ? 'sign-in' : 'sign-ins')),
    cell(st.groups, t('grup', st.groups === 1 ? 'group' : 'groups')),
    cell(st.layers, t('katman', 'layers')),
    cell(st.items, t('harita öğesi', 'map items')),
    cell(st.countries, t('ülke değişikliği', 'country changes')),
    cell(st.snapshots, t('kayıt noktası', 'save points')));
}

// ---------------------------------------------------------------- gorsel yedegi (SPEC-v12 bolum 3 madde 7)
// Proje dosyasi gorsel baytlarini tasimaz; bulten gorselleri ayri bir .zip arsivi olarak iner ve yeni komitede
// "Görsel yedeğini yükle" ile geri gelir. Kimlik her zaman Authorization basligindadir (jeton adrese yazilmaz);
// arsiv fetch + blob ile alinir. Bicim ve dogrulama sunucuda (server/media-archive.js).
const archiveUrl = (sid) => `/api/sessions/${encodeURIComponent(sid)}/media-archive`;

function archiveHeaders(extra = {}) {
  const token = loadAuth()?.token;
  return token ? { Authorization: `Bearer ${token}`, ...extra } : { ...extra };
}

async function archiveFailure(res) {
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  const err = new Error(data && data.error ? errorText(data) : t(`Sunucu hatası (${res.status})`, `Server error (${res.status})`));
  err.status = res.status;
  return err;
}

// Arsivi indirir. Doner: Blob. Hata: Error (e.status 404: yedeklenecek gorsel yok)
export async function fetchMediaArchive(sid) {
  const res = await fetch(archiveUrl(sid), { headers: archiveHeaders({ Accept: 'application/zip' }), cache: 'no-store' });
  if (!res.ok) throw await archiveFailure(res);
  return res.blob();
}

// Arsivi yukler. Doner: { restored, bulletins, created, already, skipped }
export async function uploadMediaArchive(sid, file) {
  const res = await fetch(archiveUrl(sid), {
    method: 'POST', headers: archiveHeaders({ Accept: 'application/json', 'Content-Type': 'application/zip' }), body: file,
  });
  if (!res.ok) throw await archiveFailure(res);
  return res.json();
}

// Proje dosyasindan acilan komitede gorselleri geri yukler (Kriz Masasi). Doner: sonuc ya da null (vazgecildi)
export async function restoreMediaDialog(ctx) {
  const store = ctx && ctx.store;
  const sid = store && store.raw.session ? store.raw.session.id : '';
  if (!sid || (store && !store.isAdmin())) {
    ui.toast(t('Görsel yedeğini yalnız Kriz Masası yükleyebilir', 'Only Crisis Staff can upload the image backup'), 'error');
    return null;
  }
  const file = await ui.pickFile('.zip,application/zip');
  if (!file) return null;
  if (!/\.zip$/i.test(String(file.name || '')) && file.type !== 'application/zip') {
    ui.toast(t('Görsel yedeği bir .zip dosyası olmalı', 'The image backup must be a .zip file'), 'error', 6000);
    return null;
  }
  ui.toast(t('Görsel yedeği yükleniyor…', 'Uploading the image backup…'), 'info', 4000);
  try {
    const r = await uploadMediaArchive(sid, file);
    if (r.restored > 0) {
      ui.toast(t('{n} görsel geri yüklendi ({b} bülten).', '{n} images restored ({b} bulletins).', { n: r.restored, b: r.bulletins }), 'ok', 7000);
    } else if (r.already > 0) {
      ui.toast(t('Bu yedekteki görseller zaten bültenlerde.', 'The images in this backup are already in the bulletins.'), 'info', 7000);
    } else {
      ui.toast(t('Geri yüklenecek görsel bulunamadı: bu yedeğin bültenleri bu komitede yok.', 'No images to restore: the bulletins of this backup are not in this committee.'), 'warn', 9000);
    }
    if (r.skipped > 0) {
      ui.toast(t('{n} görsel atlandı (bülteni bu komitede yok ya da bülten dolu).', '{n} images were skipped (their bulletin is not in this committee or is full).', { n: r.skipped }), 'warn', 9000);
    }
    return r;
  } catch (e) {
    ui.toast(ui.errorMessage(e), 'error', 9000);
    return null;
  }
}

// ---------------------------------------------------------------- disa aktarma (admin)

export async function exportProjectDialog(ctx) {
  const store = ctx && ctx.store;
  const apiRef = (ctx && ctx.api) || api;
  if (store && !store.isAdmin()) { ui.toast(t('Proje dosyasını yalnız Kriz Masası indirebilir', 'Only Crisis Staff can download the project file'), 'error'); return false; }

  const useEnc = ui.el('input', { type: 'checkbox', checked: true });
  const pass1 = ui.el('input.input', { type: 'password', autocomplete: 'new-password', placeholder: t('En az 8 karakter', 'At least 8 characters') });
  const pass2 = ui.el('input.input', { type: 'password', autocomplete: 'new-password', placeholder: t('Şifreyi tekrar yazın', 'Type the password again') });
  const passBox = ui.el('div.zm-project', {},
    ui.el('label.field', {}, ui.el('span', {}, t('Dosya şifresi', 'File password')), pass1),
    ui.el('label.field', {}, ui.el('span', {}, t('Şifre (tekrar)', 'Password (again)')), pass2),
    ui.el('p.zm-note', {}, t(
      'Şifreli dosyada oturum adı da şifrelenir; dosya adı genel olur (zorby-map-tarih.zorby).',
      'In an encrypted file the session name is encrypted too; the file gets a generic name (zorby-map-date.zorby).',
    )),
    ui.el('p.zm-note', {}, t('Görsel yedeği (.zip) şifrelenmez.', 'The image backup (.zip) is not encrypted.')));
  useEnc.addEventListener('change', () => {
    passBox.hidden = !useEnc.checked;
    pass1.disabled = !useEnc.checked;
    pass2.disabled = !useEnc.checked;
  });
  const sessionName = store && store.raw.session ? pick(store.raw.session, 'name') : '';
  // SPEC-v11 karar 11 (GR-7): proje dosyasi bulten gorsellerinin baytlarini tasimaz; gorselli bulten varsa soylenir
  const hasBulletinMedia = !!(store && Array.isArray(store.raw.bulletins) && store.raw.bulletins.some((b) => b && Array.isArray(b.media) && b.media.length));
  // SPEC-v12 madde 7: gorseller ayri bir .zip arsivi olarak da iner (varsayilan kapali; tek dosya bugunku gibi)
  const withMedia = ui.el('input.zm-project-media-input', { type: 'checkbox' });
  // SPEC-v46 AL-09: buyuk komitede dosyayi sisiren kayit noktalaridir; onlarsiz dosya haritanin ve ulkelerin bugunku halini tasir
  const withRounds = ui.el('input', { type: 'checkbox', checked: true });
  const restoreBtn = ui.el('button.btn.sm.zm-project-media-restore', {
    type: 'button',
    onclick: async () => {
      restoreBtn.disabled = true;
      try { await restoreMediaDialog(ctx); } finally { restoreBtn.disabled = false; }
    },
  }, t('Görsel yedeğini yükle (.zip)…', 'Upload image backup (.zip)…'));
  const mediaBox = ui.el('div.zm-project-media', {},
    ui.el('div.zm-sec-label', {}, t('Bülten görselleri', 'Bulletin images')),
    hasBulletinMedia ? ui.el('label.zm-check', {}, withMedia, t('Görselleri de indir (ayrı .zip dosyası)', 'Also download the images (separate .zip file)')) : null,
    ui.el('p.zm-note', {}, t(
      'Proje dosyasından açılan yeni komitede Kriz Masası olarak bu pencereyi açın ve görsel yedeğini yükleyin; görseller bültenlerine geri döner.',
      'In the new committee opened from the project file, open this window as Crisis Staff and upload the image backup; the images return to their bulletins.',
    )),
    ui.el('div', {}, restoreBtn));
  const body = ui.el('div.zm-project', {},
    ui.el('div.zm-project-info', {}, t(
      'Oturum zaten sunucuda otomatik kaydediliyor. Bu dosya ek bir yedek ya da başka bir bilgisayara taşımak içindir.',
      'The session is already saved on the server automatically. This file is an extra backup or a way to move it to another computer.',
    )),
    ui.el('p.zm-note', {}, t(
      'Proje dosyası oturumun tamamını içerir: katmanlar, öğeler, ülke değişiklikleri, kayıt noktaları, girişler ve şifrelerin özetleri. Paylaşacaksanız şifreleyin.',
      'The project file contains the whole session: layers, items, country changes, save points, sign-ins and their password hashes. Encrypt it if you will share it.',
    )),
    ui.el('label.zm-check', {}, withRounds, t('Kayıt noktaları da dosyada olsun', 'Include the save points')),
    hasBulletinMedia ? ui.el('p.zm-note.zm-project-media-note', {}, t(
      'Bülten görselleri bu dosyaya girmez. Dosyadan açılan kopyada görselli bültenlerin yalnız notu kalır; yalnız görselden oluşan bültenler taşınmaz. Görselleri taşımak için aşağıdan ayrı görsel yedeğini de indirin.',
      'Bulletin images are not included in this file. In a copy opened from the file, bulletins with images keep only their note; image-only bulletins are not carried over. To carry the images, also download the separate image backup below.',
    )) : null,
    ui.el('label.zm-check', {}, useEnc, t('Dosyayı şifrele (AES-GCM 256)', 'Encrypt the file (AES-GCM 256)')),
    passBox,
    ui.el('p.zm-note', {}, t('Şifreyi unutursanız dosya açılamaz; şifre hiçbir yerde saklanmaz.', 'If you forget the password the file cannot be opened; the password is not stored anywhere.')),
    mediaBox);

  const res = await ui.modal({
    title: t('Proje dosyası indir', 'Download project file'),
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('İndir', 'Download'),
        kind: 'primary',
        onClick: async (mctx) => {
          const encrypt = useEnc.checked;
          if (encrypt) {
            if (pass1.value.length < 8) { ui.toast(t('Şifre en az 8 karakter olmalı', 'The password must be at least 8 characters'), 'error'); pass1.focus(); return false; }
            if (pass1.value !== pass2.value) { ui.toast(t('Şifreler eşleşmiyor', 'The passwords do not match'), 'error'); pass2.focus(); return false; }
          }
          const btn = mctx.box.querySelector('.btn.primary');
          if (btn) { btn.disabled = true; btn.textContent = encrypt ? t('Şifreleniyor...', 'Encrypting...') : t('Hazırlanıyor...', 'Preparing...'); }
          try {
            const project = await apiRef.exportProject();
            if (!withRounds.checked) {
              project.snapshots = [];
              const big = project.tooLargeToImport;
              delete project.tooLargeToImport;
              if (big && new Blob([JSON.stringify(project)]).size > big.limit) project.tooLargeToImport = big;
            }
            const out = encrypt ? await encryptProject(project, pass1.value) : project;
            // Sifreli dosyanin adi da oturum adini tasimaz (dosya adi her yerde acik metindir).
            const base = encrypt ? 'zorby-map' : safeName(project.name || project.nameEn || sessionName);
            ui.download(`${base}-${stamp()}.zorby`, JSON.stringify(out), 'application/json');
            // gorsel yedegi: proje dosyasi indikten sonra; gorseller sifrelenmez (pencerede yazar)
            let media = null;
            if (hasBulletinMedia && withMedia.checked && store && store.raw.session) {
              if (btn) btn.textContent = t('Görseller hazırlanıyor...', 'Preparing the images...');
              try {
                const zip = await fetchMediaArchive(store.raw.session.id);
                ui.download(`${encrypt ? 'zorby-map' : base}-gorseller-${stamp()}.zip`, zip, 'application/zip');
                media = { ok: true };
              } catch (e) {
                media = { ok: false, error: ui.errorMessage(e) };
              }
            }
            return { encrypted: encrypt, tooLarge: project.tooLargeToImport || null, media };
          } catch (e) {
            ui.toast(ui.errorMessage(e),'error', 6000);
            if (btn) { btn.disabled = false; btn.textContent = t('İndir', 'Download'); }
            return false;
          }
        },
      },
    ],
  });
  if (res) ui.toast(res.encrypted ? t('Şifreli proje dosyası indirildi', 'Encrypted project file downloaded') : t('Proje dosyası indirildi', 'Project file downloaded'), 'ok');
  if (res && res.media && res.media.ok) ui.toast(t('Görsel yedeği de indirildi (.zip)', 'The image backup was downloaded too (.zip)'), 'ok');
  if (res && res.media && !res.media.ok) {
    ui.toast(t('Proje dosyası indi ama görsel yedeği indirilemedi: {m}', 'The project file was downloaded but the image backup failed: {m}', { m: res.media.error }), 'error', 9000);
  }
  // Sunucu dosyanin geri yukleme sinirini astigini soyler: indirildi ama baska sunucuya yuklenemeyebilir
  if (res && res.tooLarge) ui.toast(t(res.tooLarge.message || '', res.tooLarge.messageEn || res.tooLarge.message || ''), 'warn', 15000);
  return !!res;
}

// ---------------------------------------------------------------- ice aktarma (giris ekrani)

async function askPassword(fileName, attempt) {
  const input = ui.el('input.input', { type: 'password', autocomplete: 'current-password' });
  const body = ui.el('div.zm-project', {},
    ui.el('p.zm-note', {}, t('"{f}" şifreli. Dışa aktarırken belirlenen dosya şifresini girin.', '"{f}" is encrypted. Enter the file password chosen at export.', { f: fileName })),
    attempt > 0 ? ui.el('div.zm-warn.danger', {}, t('Şifre yanlış ya da dosya bozuk. Tekrar deneyin.', 'Wrong password or corrupt file. Try again.')) : null,
    ui.el('label.field', {}, ui.el('span', {}, t('Dosya şifresi', 'File password')), input));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') body.closest('.modal')?.querySelector('.btn.primary')?.click();
  });
  return ui.modal({
    title: t('Şifreli proje dosyası', 'Encrypted project file'),
    body,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      { label: t('Aç', 'Open'), kind: 'primary', onClick: () => (input.value ? input.value : false) },
    ],
  });
}

// Doner: { sessionId, code, name } ya da null
export async function importProjectDialog() {
  const file = await ui.pickFile('.zorby,.json,application/json');
  if (!file) return null;
  if (file.size > MAX_FILE_BYTES) { ui.toast(t('Dosya çok büyük', 'The file is too large'), 'error'); return null; }

  let raw;
  try {
    raw = await readProjectFile(file);
  } catch (e) {
    ui.toast(ui.errorMessage(e),'error', 6000);
    return null;
  }

  let project = raw;
  if (isEncrypted(raw)) {
    project = null;
    for (let attempt = 0; attempt < 10 && !project; attempt++) {
      const pass = await askPassword(file.name, attempt);
      if (pass === null) return null;
      try {
        project = await decryptProject(raw, pass);
      } catch (e) {
        if (e.code !== 'BAD_PASSWORD') { ui.toast(ui.errorMessage(e),'error', 6000); return null; }
      }
    }
    if (!project) { ui.toast(t('Çok fazla hatalı deneme', 'Too many failed attempts'), 'error'); return null; }
  }

  try {
    validateProject(project);
  } catch (e) {
    ui.toast(ui.errorMessage(e),'error', 7000);
    return null;
  }

  // SPEC-v17 A: sablon dosyasi kendi penceresinde acilir (komite adi + Kriz Masasi hesabi). Donus sunucunun yanitidir,
  // OLDUGU GIBI (token, profile.username, sessionName): main.js openProjectImport jetonla girer (finishCreate).
  if (isTemplateFile(project)) {
    const mod = await import('./template.js');
    return mod.importTemplateDialog(project);
  }

  const st = projectStats(project);
  // Kurulum anahtari (gece 9 Kas istemci 4): sunucu bu istek icin istiyorsa alan gorunur, anahtar baslikta gider
  const keyInput = ui.el('input.input', { type: 'password', maxlength: 200, autocomplete: 'off', spellcheck: 'false', 'aria-label': t('Kurulum anahtarı', 'Setup key') });
  const keyRow = ui.el('label.field', {}, ui.el('span', {}, t('Kurulum anahtarı', 'Setup key')), keyInput,
    ui.el('small.hint', {}, t('Bu sunucuda komite açmak için sunucuyu kuran kişinin verdiği anahtar gerekir.', 'Opening a committee on this server needs the key from the person who set up the server.')));
  keyRow.hidden = true;
  const info = await fetchServerInfo();
  if (info && info.setupKeyRequired === true) keyRow.hidden = false;
  const confirmBody = ui.el('div.zm-project', {},
    ui.el('div.zm-project-name', {}, ui.el('span.zm-note', {}, t('Oturum', 'Session')), ui.el('b', {}, st.name)),
    statsGrid(st),
    ui.el('p.zm-note', {}, t(
      'Bu dosyadan yeni bir kriz oturumu açılacak; yeni bir katılım kodu üretilir. Dosyadaki eski oturum (varsa) etkilenmez.',
      'A new crisis session will be created from this file with a new join code. The original session (if any) is not affected.',
    )),
    keyRow);
  const imported = await ui.modal({
    title: t('Proje dosyasından aç', 'Open from project file'),
    body: confirmBody,
    wide: true,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Oturumu oluştur', 'Create session'),
        kind: 'primary',
        onClick: async (mctx) => {
          const btn = mctx.box.querySelector('.btn.primary');
          if (btn) { btn.disabled = true; btn.textContent = t('Oluşturuluyor...', 'Creating...'); }
          try {
            const { format, version, encrypted, ...rest } = project;
            if (!keyRow.hidden && !keyInput.value.trim()) throw new Error(t('Kurulum anahtarını yazın.', 'Enter the setup key.'));
            return await api.importProject({ ...rest, format: PROJECT_FORMAT, version: PROJECT_VERSION }, { setupKey: keyRow.hidden ? '' : keyInput.value });
          } catch (e) {
            // 403 ve alan gizli: sunucu anahtar istiyor olabilir, bilgi tazelenip alan acilir
            if (e && e.status === 403 && keyRow.hidden) {
              const fresh = await fetchServerInfo({ fresh: true });
              if (fresh && fresh.setupKeyRequired === true) { keyRow.hidden = false; keyInput.focus(); }
            }
            ui.toast(ui.errorMessage(e),'error', 7000);
            if (btn) { btn.disabled = false; btn.textContent = t('Oturumu oluştur', 'Create session'); }
            return false;
          }
        },
      },
    ],
  });
  if (!imported || !imported.code) return null;

  await showJoinCode(imported, st);
  return imported;
}

// res: { code, name }, st: projectStats sonucu
export async function showJoinCode(res, st) {
  const codeEl = ui.el('div.zm-code-big', { 'aria-label': t('Katılım kodu', 'Join code') }, res.code);
  const copyBtn = ui.el('button.btn', {
    type: 'button',
    onclick: async () => {
      try {
        await navigator.clipboard.writeText(res.code);
        ui.toast(t('Kod kopyalandı', 'Code copied'), 'ok');
      } catch {
        const r = document.createRange();
        r.selectNodeContents(codeEl);
        const sel = window.getSelection();
        sel.removeAllRanges();
        sel.addRange(r);
        ui.toast(t('Kodu seçtim; Ctrl+C ile kopyalayın', 'The code is selected; copy it with Ctrl+C'), 'info');
      }
    },
  }, t('Kodu kopyala', 'Copy code'));
  const body = ui.el('div.zm-project', {},
    ui.el('div.zm-project-name', {}, ui.el('span.zm-note', {}, t('Oturum oluşturuldu', 'Session created')), ui.el('b', {}, pick(res, 'name') || st.name)),
    ui.el('div', {}, ui.el('span.zm-note', {}, t('Yeni katılım kodu', 'New join code')), codeEl),
    ui.el('div.zm-code-actions', {}, copyBtn),
    ui.el('p.zm-note', {}, t(
      'Eski girişlerin kullanıcı adları ve şifreleri bu oturumda da geçerli ({p} taraf girişi, {a} Kriz Masası hesabı). Herkes yalnız bu yeni kodla, kendi eski kullanıcı adı ve şifresiyle giriş yapar. Eski oturum kodu bu oturum için çalışmaz.',
      `The usernames and passwords of the old sign-ins still work in this session ({p} party ${st.parties === 1 ? 'sign-in' : 'sign-ins'}, {a} Crisis Staff ${st.admins === 1 ? 'account' : 'accounts'}). Everyone signs in with this new code and their old username and password. The old session code does not work for this session.`,
      { p: st.parties, a: st.admins },
    )),
    res.skipped ? ui.el('p.zm-warn', {}, t('Dosyadaki {n} kayıt okunamadığı için atlandı (öğe, ülke ya da birlik türü).', res.skipped === 1 ? '1 entry in the file could not be read and was skipped (item, country or unit type).' : '{n} entries in the file could not be read and were skipped (items, countries or unit types).', { n: res.skipped })) : null,
    ui.el('p.zm-note', {}, t(
      'Görsel yedeğiniz (.zip) varsa: bu oturuma Kriz Masası olarak girin ve sağ üstteki kullanıcı menüsünden "Görsel yedeğini yükle"yi seçin.',
      'If you have an image backup (.zip): sign in to this session as Crisis Staff and choose "Upload image backup" from the user menu at the top right.',
    )));
  await ui.modal({
    title: t('Oturum hazır', 'Session ready'),
    body,
    actions: [{ label: t('Tamam', 'OK'), value: true, kind: 'primary' }],
  });
}
