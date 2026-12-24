// Zorby Map: kurgusal Model BM kriz haritasi. SPEC-v17 A: sablon penceresi (indirme) ve sablondan yeni komite (acma).
// Zararsiz bir egitim ve oyun yazilimi; "birlik", "kayip" sozcukleri masa oyununun kurgusal sayilaridir.
// Ayiklama sunucuda yapilir (server/template.js scrubTemplate); bu modul yalniz secim, sayim ve form isidir.
// - exportTemplateDialog(ctx, deps): neyin gelip gelmedigi listesi (sayilarla), kaynak secimi (bugunku hal ya da kriz
//   turu; once elle kaydedilenler, sonda "(otomatik)"; icerigi olmayan tur secilemez, K-11), oyun tarihi kutusu
//   (varsayilan kapali), dosya sifreleme (varsayilan acik, proje dosyasindaki gibi), indir.
// - importTemplateDialog(project, deps): komite adi + Kriz Masasi hesabi formu; donus sunucunun yanitidir (jetonlu).
// - Saf islevler (testler dogrudan sinar): templateStats, partyItemCount, sourceOptions, checkTemplateForm,
//   templateFileName, comingRows, notComingRows.
import { api as defaultApi, op as defaultOp } from '../api.js';
import * as ui from '../ui.js';
import { t, pick } from '/shared/i18n.js';
import { mapSame, withPointName } from '/shared/given-names.js';
import { isAutoRound } from '/shared/rounds.js';
import { validUsername } from '/shared/schema.js';
import { encryptProject } from './project.js';
import { fetchServerInfo } from '../shell.js';

export const MIN_ADMIN_PASSWORD = 8; // server/auth.js ile ayni kural

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);

// Kriz Masasi olmayan hesaplarin cizdigi ogelerin sayisi (sablona gelmez). state: store.raw bicimi. Sunucuyla ayni
// kural (v17 duzeltme R4-3): createdBy bos ya da bugunku bir Kriz Masasi hesabi degilse (silinmis hesap dahil) taraf
// cizimi. Profil listesi olmayan durum (sablon dosyasi) hic oge dusurmez: dosya zaten ayiklanmistir.
export function partyItemCount(state) {
  if (!state || !Array.isArray(state.profiles)) return 0;
  const admins = new Set(state.profiles.filter((p) => isObj(p) && p.role === 'admin').map((p) => p.id));
  return arr(state.items).filter((it) => isObj(it) && it.createdBy && !admins.has(it.createdBy)).length;
}

// Sablona gelecek seylerin sayilari. state: store.raw (Kriz Masasi) ya da sablon dosyasi.
export function templateStats(state) {
  const s = isObj(state) ? state : {};
  const session = isObj(s.session) ? s.session : s;
  const party = partyItemCount(s);
  return {
    layers: arr(s.layers).length,
    items: arr(s.items).length - party,
    countries: isObj(s.countries) ? Object.keys(s.countries).length : 0,
    palette: arr(s.palette).length,
    unitTypes: arr(s.unitTypes).length,
    factions: arr(s.factions).length,
    views: arr(session.views).length,
    prepared: arr(session.prepared).length,
    partyItems: party,
  };
}

// Kaynak secimi: once "Bugunku hal", sonra elle kaydedilen turlar (eskiden yeniye: "ilk tur" ustte), sonda otomatik
// turlar "(otomatik)" etiketiyle. Icerigi olmayan tur (missing) secilemez. list: snapshot:list basliklari.
export function sourceOptions(list) {
  const rounds = arr(list).filter((x) => isObj(x) && typeof x.id === 'string' && x.id);
  const byTime = (a, b) => (Number(a.createdAt) || 0) - (Number(b.createdAt) || 0);
  const label = (x) => {
    const name = (t(x.name || '', x.nameEn || '') || x.name || x.nameEn || '').trim() || t('Adsız kayıt', 'Untitled save point');
    const auto = isAutoRound(x) ? ` ${t('(otomatik)', '(automatic)')}` : '';
    const gone = x.missing === true ? ` ${t('(içerik yok)', '(no content)')}` : '';
    return `${name}${auto}${gone}`;
  };
  const row = (x) => ({ value: x.id, label: label(x), disabled: x.missing === true, auto: isAutoRound(x) });
  return [
    { value: '', label: t('Bugünkü hâl', "Today's state"), disabled: false, auto: false },
    ...rounds.filter((x) => !isAutoRound(x)).sort(byTime).map(row),
    ...rounds.filter((x) => isAutoRound(x)).sort(byTime).map(row),
  ];
}

// Gelir listesi: [{ label, count|null }]
export function comingRows(st) {
  return [
    { label: t('Katmanlar', 'Layers'), count: st.layers },
    { label: t('Harita öğeleri (gizliler gizli kalır)', 'Map items (hidden ones stay hidden)'), count: st.items },
    { label: t('Ülke ve sınır değişiklikleri', 'Country and border changes'), count: st.countries },
    { label: t('Birlik kataloğu ve kuvvet düzeni', 'Unit catalog and order of battle'), count: st.unitTypes },
    { label: t('Taraflar (ordu ve ilişki, giriş hariç)', 'Parties (army and relations, no sign-ins)'), count: st.factions },
    { label: t('Denge ayarları', 'Balance settings'), count: null },
    { label: t('Kayıtlı görünümler', 'Saved views'), count: st.views },
    { label: t('Hazır güncellemeler (görselsiz)', 'Prepared updates (without images)'), count: st.prepared },
    { label: t('Açılış görünümü ve altlık', 'Opening view and basemap'), count: null },
  ];
}

// st verilirse (indirme penceresi) ikinci satir dusen cizimlerin kuralini ve sayisini soyler (v17 R4-3: silinmis hesabin
// cizdigi oge de duser; sayi partyItemCount ile, sunucu kuraliyla ayni). st yoksa (ice aktarma ekrani) yalniz metinler.
export function notComingRows(st = null) {
  const drawn = st && Number.isFinite(st.partyItems)
    ? [{ label: t('Taraf girişlerinin ve silinmiş girişlerin çizdiği öğeler', 'Items drawn by party sign-ins and by deleted sign-ins'), count: st.partyItems }]
    : [];
  return [
    t('Tarafların girişleri ve şifreleri', 'Sign-ins and passwords of the parties'),
    t('Yalnız girişi olan taraflar (ör. basın, gözlemci)', 'Parties that only have a sign-in (e.g. press, observers)'),
    ...drawn,
    t('Kabineler (grup)', 'Cabinets (groups)'),
    t('Günlük', 'Log'),
    t('Bültenler ve görselleri', 'Bulletins and their images'),
    t('Kayıt noktaları', 'Save points'),
    t('Çatışma raporları', 'Battle reports'),
    t('Esirler', 'Prisoners'),
    t('İstihbarat açılışları', 'Intelligence reveals'),
    t('Düzenleme izinleri', 'Edit permissions'),
    t('Geri sayım', 'Countdown'),
    t('Geri alma geçmişi', 'Undo history'),
    t('Katılım kodu', 'Join code'),
  ];
}

// Form denetimi (sunucu kuralinin aynisi). Doner: null ya da { field, message }
export function checkTemplateForm({ name = '', username = '', password = '', password2 = '', setupKey = '', needKey = false } = {}) {
  if (!String(name).trim()) return { field: 'name', message: t('Komite adını yazın.', 'Enter the committee name.') };
  const u = String(username).trim();
  if (!u) return { field: 'username', message: t('Bir kullanıcı adı yazın (ör. kriz_masasi).', 'Enter a username (e.g. crisis_staff).') };
  if (!validUsername(u)) return { field: 'username', message: t('Kullanıcı adı 2-64 karakter olmalı; harf, rakam, _ . - kullanılabilir.', 'The username must be 2-64 characters; letters, digits, _ . - are allowed.') };
  if (String(password).length < MIN_ADMIN_PASSWORD) {
    return { field: 'password', message: t('Kriz Masası şifresi en az {n} karakter olmalı.', 'The Crisis Staff password must be at least {n} characters.', { n: MIN_ADMIN_PASSWORD }) };
  }
  if (password !== password2) return { field: 'password2', message: t('Şifreler eşleşmiyor.', 'The passwords do not match.') };
  if (needKey && !String(setupKey).trim()) return { field: 'setupKey', message: t('Kurulum anahtarını yazın.', 'Enter the setup key.') };
  return null;
}

function stamp(d = new Date()) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
}
function safeName(s) {
  const map = { ç: 'c', ğ: 'g', ı: 'i', ö: 'o', ş: 's', ü: 'u', Ç: 'C', Ğ: 'G', İ: 'I', Ö: 'O', Ş: 'S', Ü: 'U' };
  return String(s || 'zorby-map').replace(/[çğıöşüÇĞİÖŞÜ]/g, (c) => map[c]).replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'zorby-map';
}

// Sifreli dosyanin adi komite adini tasimaz (dosya adi her yerde acik metindir)
export function templateFileName(name, encrypted, d = new Date()) {
  return `${encrypted ? 'zorby-map' : safeName(name)}-sablon-${stamp(d)}.zorby`;
}

function listBox(title, items) {
  return ui.el('section.zm-tpl-list', {},
    ui.el('h3', {}, title),
    ui.el('ul', {}, ...items.map((x) => (typeof x === 'string'
      ? ui.el('li', {}, x)
      : ui.el('li', {}, x.label, x.count === null ? null : ui.el('span.zm-tpl-count', {}, ` (${x.count})`))))));
}

// ---------------------------------------------------------------- indirme (Kriz Masasi)

const unreadableRound = () => t('Bu kayıt noktasının içeriği okunamadı; başka bir kaynak seçin.',
  'The content of this save point could not be read; choose another source.');

// deps (test icin): { api, op, download, encrypt }. Doner: sonuc nesnesi ya da false (vazgecildi / yetki yok)
export async function exportTemplateDialog(ctx, deps = {}) {
  const store = ctx && ctx.store;
  const apiRef = deps.api || (ctx && ctx.api) || defaultApi;
  const opRef = deps.op || defaultOp;
  const download = deps.download || ui.download;
  const encryptFn = deps.encrypt || encryptProject;
  if (!store || !store.isAdmin() || store.isViewingAs()) {
    ui.toast(t('Şablon dosyasını yalnız Kriz Masası indirebilir', 'Only Crisis Staff can download the template file'), 'error');
    return false;
  }
  const st = templateStats(store.raw);
  const sessionName = store.raw.session ? pick(store.raw.session, 'name') : '';

  const source = ui.el('select.input.zm-tpl-source-select', { 'aria-label': t('Kaynak', 'Source') });
  const fillSource = (list) => {
    ui.clear(source);
    for (const o of sourceOptions(list)) {
      const opt = ui.el('option', { disabled: o.disabled }, o.label);
      opt.value = o.value;
      source.append(opt);
    }
    source.value = '';
  };
  fillSource([]);
  const roundsNote = ui.el('p.zm-note.zm-tpl-rounds-note', { 'aria-live': 'polite' }, t('Kayıt noktaları yükleniyor…', 'Loading save points…'));
  const countsNote = ui.el('p.zm-note.zm-tpl-counts-note', { hidden: true },
    t('Sayılar bugünkü hâle göredir; seçilen kayıtta farklı olabilir.', "The counts are for today's state; they may differ in the chosen save point."));
  source.addEventListener('change', () => { countsNote.hidden = !source.value; });
  Promise.resolve().then(() => opRef('snapshot:list', {})).then((r) => {
    const list = mapSame(r && Array.isArray(r.snapshots) ? r.snapshots : [], withPointName);
    const keep = source.value;
    fillSource(list);
    if (keep && [...source.querySelectorAll('option')].some((o) => o.value === keep && !o.disabled)) source.value = keep;
    roundsNote.textContent = list.length
      ? t('Uygulanmış çatışma kayıpları birlik sayılarına işlenmiştir; oyun öncesi hâli istiyorsanız ilk kayıt noktasını seçin.',
        'Applied battle losses are already in the unit counts; if you want the state before play, choose the first save point.')
      : t('Bu komitede kayıt noktası yok: şablon bugünkü hâlden alınır.', 'This committee has no save points: the template is taken from today\'s state.');
  }).catch(() => {
    roundsNote.textContent = t('Kayıt noktaları yüklenemedi; şablon bugünkü hâlden alınır.', "The save points could not be loaded; the template is taken from today's state.");
  });

  const withDates = ui.el('input.zm-tpl-dates', { type: 'checkbox' });
  const useEnc = ui.el('input.zm-tpl-encrypt', { type: 'checkbox', checked: true });
  const pass1 = ui.el('input.input.zm-tpl-pass1', { type: 'password', autocomplete: 'new-password', placeholder: t('En az 8 karakter', 'At least 8 characters') });
  const pass2 = ui.el('input.input.zm-tpl-pass2', { type: 'password', autocomplete: 'new-password', placeholder: t('Şifreyi tekrar yazın', 'Type the password again') });
  const passBox = ui.el('div.zm-project', {},
    ui.el('label.field', {}, ui.el('span', {}, t('Dosya şifresi', 'File password')), pass1),
    ui.el('label.field', {}, ui.el('span', {}, t('Şifre (tekrar)', 'Password (again)')), pass2));
  useEnc.addEventListener('change', () => {
    passBox.hidden = !useEnc.checked;
    pass1.disabled = !useEnc.checked;
    pass2.disabled = !useEnc.checked;
  });
  const errBox = ui.el('div.form-error', { hidden: true });

  const body = ui.el('div.zm-project.zm-tpl', {},
    ui.el('div.zm-project-info', {}, t(
      'Bu komitenin haritasından yeni bir komite açmak için. Her yıl aynı haritayla başlayan konferanslar içindir.',
      "For opening a new committee from this committee's map. Meant for conferences that start with the same map every year.",
    )),
    ui.el('div.zm-tpl-source', {},
      ui.el('label.field', {}, ui.el('span', {}, t('Kaynak', 'Source')), source),
      roundsNote, countsNote),
    ui.el('div.zm-tpl-lists', {},
      listBox(t('Gelir', 'Included'), comingRows(st)),
      listBox(t('Gelmez', 'Not included'), notComingRows(st))),
    ui.el('p.zm-note.zm-tpl-change', {}, t(
      '"Seçili taraflar" görünürlüğü olan her şey "Sadece Kriz Masası" olur; hiçbir şey kendiliğinden herkese açılmaz. Cephane, ikmal, onarım ve yaralılar sıfırlanır.',
      'Anything visible to "Selected parties" becomes "Crisis Staff only"; nothing is opened to everyone by itself. Ammunition, supply, repairs and wounded are reset.',
    )),
    st.partyItems > 0 ? ui.el('p.zm-note.zm-tpl-party', {}, t('Taraf girişlerinin ve silinmiş girişlerin çizdiği {n} öğe gelmez.', '{n} items drawn by party sign-ins or by deleted sign-ins are not included.', { n: st.partyItems })) : null,
    ui.el('label.zm-check', {}, withDates, t('Oyun tarihini ve hava/saat koşullarını ekle', 'Include the game date and weather/time conditions')),
    // SPEC-v40 BR-04
    ui.el('p.hint.zm-tpl-dates-note', {}, t('Tarih eklenmezse kurlar bugünkü değeriyle yerleşmiş sayılır ve borç vadeleri boş gelir.',
      'Without the date, exchange rates count as settled at their current value and debt due dates come empty.')),
    ui.el('label.zm-check', {}, useEnc, t('Dosyayı şifrele (AES-GCM 256)', 'Encrypt the file (AES-GCM 256)')),
    passBox,
    ui.el('p.zm-note', {}, t('Gizli öğeler senaryonun sırrıdır; dosyayı paylaşacaksanız şifreleyin. Şifreyi unutursanız dosya açılamaz.',
      'Hidden items are the secrets of the scenario; encrypt the file if you will share it. If you forget the password the file cannot be opened.')),
    errBox);

  const res = await ui.modal({
    title: t('Şablon dosyası indir', 'Download template file'),
    body,
    wide: true,
    extraClass: 'zm-tpl-modal',
    onOpen: () => { setTimeout(() => { try { source.focus(); } catch { /* odak verilemedi */ } }, 40); },
    autoFocusInput: false,
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('İndir', 'Download'),
        kind: 'primary',
        onClick: async (mctx) => {
          const encrypt = useEnc.checked;
          if (encrypt) {
            if (pass1.value.length < 8) { ui.showFieldError(errBox, t('Şifre en az 8 karakter olmalı', 'The password must be at least 8 characters'), pass1); return false; }
            if (pass1.value !== pass2.value) { ui.showFieldError(errBox, t('Şifreler eşleşmiyor', 'The passwords do not match'), pass2); return false; }
          }
          // v17 duzeltme R2-6: icerigi okunamayan tur (sunucu 404) secili kaldiysa yeniden istenmez
          const chosen = [...source.querySelectorAll('option')].find((o) => o.value === source.value);
          if (chosen && chosen.disabled) { ui.showFieldError(errBox, unreadableRound(), source); return false; }
          ui.showFieldError(errBox, '');
          const btn = mctx.box.querySelector('.btn.primary');
          if (btn) btn.textContent = encrypt ? t('Şifreleniyor…', 'Encrypting…') : t('Hazırlanıyor…', 'Preparing…');
          try {
            const doc = await apiRef.exportTemplate({ round: source.value, dates: withDates.checked });
            const out = encrypt ? await encryptFn(doc, pass1.value) : doc;
            download(templateFileName(doc.name || doc.nameEn || sessionName, encrypt), JSON.stringify(out), 'application/json');
            return { encrypted: encrypt, round: source.value, dates: withDates.checked, tooLarge: doc.tooLargeToImport || null };
          } catch (e) {
            ui.showFieldError(errBox, ui.errorMessage(e));
            if (e && e.status === 404 && chosen && chosen.value) {
              chosen.disabled = true;
              chosen.textContent = `${chosen.textContent} ${t('(içerik okunamadı)', '(content unreadable)')}`;
            }
            if (btn) btn.textContent = t('İndir', 'Download');
            return false;
          }
        },
      },
    ],
  });
  if (res) ui.toast(res.encrypted ? t('Şifreli şablon dosyası indirildi', 'Encrypted template file downloaded') : t('Şablon dosyası indirildi', 'Template file downloaded'), 'ok');
  if (res && res.tooLarge) ui.toast(t(res.tooLarge.message || '', res.tooLarge.messageEn || res.tooLarge.message || ''), 'warn', 15000);
  return res || false;
}

// ---------------------------------------------------------------- sablondan yeni komite (giris ekrani)

// deps (test icin): { api, serverInfo }. Doner: sunucunun yaniti ({ sessionId, code, token, profile, sessionName, ... })
// ya da null (vazgecildi)
export async function importTemplateDialog(project, deps = {}) {
  const apiRef = deps.api || defaultApi;
  const infoFn = deps.serverInfo || fetchServerInfo;
  const st = templateStats(project);
  const field = (label, input, hint) => ui.el('label.field', {}, ui.el('span', {}, label), input, hint ? ui.el('small.hint', {}, hint) : null);
  const name = ui.el('input.input.zm-tpl-name', { maxlength: 120, autocomplete: 'off' });
  name.value = pick(project, 'name') || '';
  const display = ui.el('input.input.zm-tpl-display', { maxlength: 120, placeholder: t('ör. Kriz Masası', 'e.g. Crisis Staff') });
  const user = ui.el('input.input.zm-tpl-user', { maxlength: 64, placeholder: t('ör. kriz_masasi', 'e.g. crisis_staff'), autocomplete: 'username', spellcheck: 'false' });
  const passHint = ui.el('small.hint', { id: `zm-tpl-pass-hint-${Math.random().toString(36).slice(2, 8)}` },
    t('En az {n} karakter.', 'At least {n} characters.', { n: MIN_ADMIN_PASSWORD }));
  const pass = ui.el('input.input.zm-tpl-pass', { type: 'password', maxlength: 200, autocomplete: 'new-password', 'aria-describedby': passHint.id });
  const pass2 = ui.el('input.input.zm-tpl-pass2', { type: 'password', maxlength: 200, autocomplete: 'new-password' });
  const keyInput = ui.el('input.input.zm-tpl-key', { type: 'password', maxlength: 200, autocomplete: 'off', spellcheck: 'false' });
  const keyRow = field(t('Kurulum anahtarı', 'Setup key'), keyInput,
    t('Bu sunucuda komite açmak için sunucuyu kuran kişinin verdiği anahtar gerekir.', 'Opening a committee on this server needs the key from the person who set up the server.'));
  keyRow.hidden = true;
  Promise.resolve().then(() => infoFn()).then((info) => { if (info && info.setupKeyRequired === true) keyRow.hidden = false; }).catch(() => {});
  const errBox = ui.el('div.form-error', { hidden: true });
  const cell = (n, lab) => ui.el('div.zm-project-stat', {}, ui.el('b', {}, String(n)), ui.el('span', {}, lab));
  const fields = { name, username: user, password: pass, password2: pass2, setupKey: keyInput };
  const body = ui.el('div.zm-project.zm-tpl', {},
    ui.el('div.zm-project-info', {}, t(
      'Bu şablondan yeni bir komite açılır: harita ve taraflar (ordu ve ilişki) hazır gelir, girişler ve geçmiş boş başlar. Kriz Masası hesabını şimdi kurun.',
      'A new committee is opened from this template: the map and the parties (army and relations) come ready, sign-ins and history start empty. Set up the Crisis Staff account now.',
    )),
    ui.el('div.zm-project-stats', {},
      cell(st.layers, t('katman', 'layers')),
      cell(st.items, t('harita öğesi', 'map items')),
      cell(st.countries, t('ülke değişikliği', 'country changes')),
      cell(st.factions, t('taraf', 'parties')),
      cell(st.unitTypes, t('birlik türü', 'unit types')),
      cell(st.prepared, t('hazır güncelleme', 'prepared updates')),
      cell(st.views, t('görünüm', 'views'))),
    ui.el('p.zm-note', {}, `${t('Gelmez', 'Not included')}: ${notComingRows().join(', ')}.`),
    // v24 (taraf-tasarim.md 11): butun taraflar girissiz gelir; toplu giris Taraflar sekmesinin basinda
    st.factions > 0 ? ui.el('p.zm-note.zm-tpl-signins', {}, t(
      'Komite açılınca Taraflar sekmesinin başındaki düğmeyle {n} tarafa tek pencereden giriş açabilirsiniz.',
      st.factions === 1 ? 'Once the committee is open, the button at the top of the Parties tab creates a sign-in for the party.'
        : 'Once the committee is open, the button at the top of the Parties tab creates sign-ins for all {n} parties in one window.',
      { n: st.factions })) : null,
    ui.el('div.zm-tpl-form', {},
      field(t('Komite adı', 'Committee name'), name),
      field(t('Adınız (görünen ad)', 'Your name (display name)'), display),
      field(t('Kullanıcı adı', 'Username'), user),
      ui.el('div.field-row', {},
        ui.el('label.field', {}, ui.el('span', {}, t('Şifre', 'Password')), pass, passHint),
        field(t('Şifre (tekrar)', 'Password (again)'), pass2)),
      keyRow,
      errBox));
  const label = t('Komiteyi oluştur', 'Create committee');
  return ui.modal({
    title: t('Şablondan yeni komite', 'New committee from a template'),
    body,
    wide: true,
    extraClass: 'zm-tpl-modal',
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label,
        kind: 'primary',
        onClick: async (mctx) => {
          const bad = checkTemplateForm({
            name: name.value, username: user.value, password: pass.value, password2: pass2.value,
            setupKey: keyInput.value, needKey: !keyRow.hidden,
          });
          if (bad) { ui.showFieldError(errBox, bad.message, fields[bad.field]); return false; }
          ui.showFieldError(errBox, '');
          const btn = mctx.box.querySelector('.btn.primary');
          if (btn) btn.textContent = t('Oluşturuluyor…', 'Creating…');
          const username = user.value.trim();
          try {
            const { encrypted, tooLargeToImport, ...file } = project; // eslint-disable-line no-unused-vars
            return await apiRef.importProject(file, {
              setupKey: keyRow.hidden ? '' : keyInput.value,
              template: {
                name: name.value.trim(), nameEn: '', adminUsername: username, adminPassword: pass.value,
                adminDisplayName: display.value.trim() || username, adminDisplayNameEn: '',
              },
            });
          } catch (e) {
            if (btn) btn.textContent = label;
            // 403 ve alan gizli: sunucu anahtar istiyor olabilir, bilgi tazelenip alan acilir
            if (e && e.status === 403 && keyRow.hidden) {
              const fresh = await Promise.resolve(infoFn({ fresh: true })).catch(() => null);
              if (fresh && fresh.setupKeyRequired === true) {
                keyRow.hidden = false;
                ui.showFieldError(errBox, t('Bu sunucu komite açmak için kurulum anahtarı istiyor.', 'This server needs a setup key to open a committee.'), keyInput);
                return false;
              }
            }
            ui.showFieldError(errBox, ui.errorMessage(e));
            return false;
          }
        },
      },
    ],
  });
}
