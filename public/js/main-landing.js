// Zorby Map: kurgusal Model BM kriz haritasi. Giris ekrani ve son oturumlar (v19 ile public/js/main.js'ten
// tasindi): komite kur, katil, son oturumlar, proje ice aktar, arsiv, kod gosterimi. Zararsiz kod.
import { store } from './store.js';
import { api, saveAuth, loadAuth, loginWithRetry } from './api.js';
import * as ui from './ui.js';
import { copyText, svgIcon, textInput, fieldBox, joinInfo, joinUrl } from './map.js';
import { validUsername, JOIN_CODE_INPUT_MAX, joinCodeLookupWanted } from '/shared/schema.js';
import { t, pick, errorText } from '/shared/i18n.js';
import { defaultLandingTab, fetchServerInfo, kickedText, takeClosedReason, landingCardOrder, LANDING_STACK_QUERY } from './shell.js';
import { attachInviteQr } from './invite-qr.js';
import { setDocTitle } from './doctitle.js';
import {
  el, clear, toast, $, ctx, LS_RECENT, LS_LEFT_TAB, MAX_RECENT, lsGet, lsSet, logo, roleBadgeText, dateShort, themeButton,
  langSwitch,
} from './main-common.js';
import { startConnection } from './main-app.js';

// ================================================================ son oturumlar (docs/SPEC-v3.md 5)

function loadRecent() {
  try {
    const v = JSON.parse(lsGet(LS_RECENT, '[]'));
    return Array.isArray(v) ? v.filter((x) => x && typeof x === 'object' && typeof x.code === 'string' && typeof x.username === 'string') : [];
  } catch { return []; }
}

function saveRecent(list) {
  const sorted = [...list].sort((a, b) => (Number(b.lastUsed) || 0) - (Number(a.lastUsed) || 0)).slice(0, MAX_RECENT);
  lsSet(LS_RECENT, JSON.stringify(sorted));
}

const sameEntry = (a, b) => String(a.code).toUpperCase() === String(b.code).toUpperCase()
  && String(a.username).toLowerCase() === String(b.username).toLowerCase();

function rememberSession(entry) {
  if (!entry || !entry.code || !entry.username) return;
  const list = loadRecent().filter((x) => !sameEntry(x, entry));
  list.unshift({ ...entry, lastUsed: Date.now() });
  saveRecent(list);
}

// Jetonu dusur (cikis ya da suresi dolmus) ama girisi hatirla: form dolu acilir
export function forgetToken(token) {
  if (!token) return null;
  let found = null;
  const list = loadRecent().map((x) => {
    if (x.token !== token) return x;
    found = { ...x };
    const rest = { ...x };
    delete rest.token;
    return rest;
  });
  saveRecent(list);
  return found;
}

function removeRecent(entry) {
  saveRecent(loadRecent().filter((x) => !sameEntry(x, entry)));
}

// Uygulamaya girince ve oturum adi degisince bu tarayicinin listesini tazele
export function rememberCurrent() {
  const me = store.raw.me;
  const s = store.raw.session;
  const auth = loadAuth();
  if (!me || !s || !auth || !auth.token) return;
  const code = s.code || auth.code || '';
  if (!code) return;
  rememberSession({
    code: String(code).toUpperCase(),
    sessionId: s.id,
    name: pick(s, 'name'),
    username: me.username,
    role: me.role,
    profileId: me.id,
    token: auth.token,
  });
}

// ================================================================ giris ekrani

function landingBackground() {
  const radar = el('div.landing-radar', { 'aria-hidden': 'true' },
    el('div.radar-ring.r1'), el('div.radar-ring.r2'), el('div.radar-ring.r3'), el('div.radar-ring.r4'),
    el('div.radar-cross'), el('div.radar-sweep'),
    el('span.blip.b1'), el('span.blip.b2'), el('span.blip.b3'), el('span.blip.b4'));
  return el('div.landing-bg', { 'aria-hidden': 'true' }, el('div.landing-grid'), radar, el('div.landing-vignette'));
}

// Etiket kutuya bagli (for/id), ipucu aria-describedby ile (T17)
export function field(text, input, hint) {
  return fieldBox(text, input, hint);
}

function busy(btn, on, text) {
  if (on) {
    btn.dataset.label = btn.textContent;
    btn.textContent = text || t('Bekleyin…', 'Please wait…');
    btn.disabled = true;
  } else {
    btn.textContent = btn.dataset.label || btn.textContent;
    btn.disabled = false;
  }
}

// Ag hatasi (sunucu kapali, baglanti yok): tarayicinin "Failed to fetch" metni yerine iki dilli kendi mesajimiz
export function errMessage(err) {
  const msg = err && err.message ? String(err.message) : String(err || '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msg)) {
    return t('Sunucuya ulaşılamadı. Bağlantıyı kontrol edip yeniden deneyin.', 'Could not reach the server. Check the connection and try again.');
  }
  // programlama hatasi ham Ingilizce metin olarak gorunmesin (genel denetim D9)
  return ui.errorMessage(err);
}

// field: hatali alan; odak oraya gider ve aria-invalid alir, hata metni gorunur alana kaydirilir (deneyim D-13)
let formErrSeq = 0;
function formError(form, msg, field = null) {
  let box = form.querySelector('.form-error');
  if (!box) { box = el('div.form-error', { role: 'alert', id: `form-error-${++formErrSeq}` }); form.querySelector('.form-actions').before(box); }
  box.textContent = msg || '';
  box.hidden = !msg;
  for (const inp of form.querySelectorAll('[aria-invalid]')) inp.removeAttribute('aria-invalid');
  if (!msg) return;
  if (field) {
    field.setAttribute('aria-invalid', 'true');
    if (box.id) field.setAttribute('aria-describedby', box.id);
    try { field.focus({ preventScroll: true }); } catch { field.focus(); }
  }
  try { box.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { /* eski tarayici */ }
}

// Davet baglantisindaki ?code= giristen sonra adres cubugunda kalmasin (projeksiyonda kod gorunmesin)
export function stripCodeFromUrl() {
  try {
    const url = new URL(location.href);
    if (!url.searchParams.has('code')) return;
    url.searchParams.delete('code');
    history.replaceState(history.state, '', url.pathname + (url.search || '') + url.hash);
  } catch { /* adres degistirilemedi */ }
}

function createCard() {
  const name = textInput({ label: t('Komite adı', 'Committee name'), max: 120, placeholder: t('ör. Lübnan Krizi JCC', 'e.g. Lebanon Crisis JCC') });
  const display = textInput({
    label: t('Adınız (görünen ad)', 'Your name (display name)'), max: 120, placeholder: t('ör. Kriz Masası', 'e.g. Crisis Staff'),
    hint: t('Haritada ve günlükte bu adla görünürsünüz.', 'You appear under this name on the map and in the log.'),
  });
  // varsayilan deger yok, ornek placeholder (T18); kullanici adi mono degil
  const user = el('input.input', { name: 'user', maxlength: 64, placeholder: t('ör. kriz_masasi', 'e.g. crisis_staff'), autocomplete: 'username', spellcheck: 'false' });
  const pass = el('input.input', { name: 'pass', type: 'password', maxlength: 200, autocomplete: 'new-password' });
  const pass2 = el('input.input', { name: 'pass2', type: 'password', maxlength: 200, autocomplete: 'new-password' });
  // Kurulum anahtari (gece 9 Kas istemci 4): sunucu bu istek icin anahtar istiyorsa (/api/info setupKeyRequired)
  // alan gorunur. Alan yoksa ya da sunucu bilgiyi vermiyorsa form eskisi gibi.
  const setupKey = el('input.input', { name: 'setupKey', type: 'password', maxlength: 200, autocomplete: 'off', spellcheck: 'false' });
  const setupRow = field(t('Kurulum anahtarı', 'Setup key'), setupKey,
    t('Bu sunucuda komite açmak için sunucuyu kuran kişinin verdiği anahtar gerekir.', 'Opening a committee on this server needs the key from the person who set up the server.'));
  setupRow.hidden = true;
  const showSetupKey = () => { setupRow.hidden = false; };
  fetchServerInfo().then((info) => { if (info && info.setupKeyRequired === true) showSetupKey(); });
  const era = el('select.input', { name: 'era', 'aria-label': t('Dönem', 'Era') },
    el('option', { value: 'modern' }, t('Modern', 'Modern')),
    el('option', { value: 'ancient' }, t('Antik', 'Ancient')));
  era.value = 'modern';
  const mapSet = el('select.input', { name: 'mapSet', 'aria-label': t('Harita seti', 'Map set') },
    el('option', { value: '' }, t('Dünya (modern)', 'World (modern)')),
    el('option', { value: 'carthagerome' }, t('Antik Akdeniz (Kartaca–Roma)', 'Ancient Mediterranean (Carthage–Rome)')));
  mapSet.value = '';
  const submit = el('button.btn.primary.block.lg', { type: 'submit' }, t('Oturumu oluştur', 'Create session'));
  const form = el('form.card-form', { novalidate: true },
    name.node,
    display.node,
    field(t('Kullanıcı adı', 'Username'), user),
    el('div.field-row', {}, field(t('Şifre', 'Password'), pass), field(t('Şifre (tekrar)', 'Password (again)'), pass2)),
    field(t('Dönem', 'Era'), era, t('Antik dönemde başlangıç tarihi MÖ 200 olur.', 'Ancient mode starts at 200 BC.')),
    field(t('Harita seti', 'Map set'), mapSet, t('Komite açılırken seçilen harita; oluşturulduktan sonra değiştirilemez.', 'The map used when the committee is created; cannot be changed afterward.')),
    setupRow,
    el('div.form-actions', {}, submit));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const username = user.value.trim();
    const body = {
      name: name.value(),
      nameEn: '',
      adminDisplayName: display.value() || username,
      adminDisplayNameEn: '',
      adminUsername: username,
      adminPassword: pass.value,
      era: era.value === 'ancient' ? 'ancient' : 'modern',
      mapSet: mapSet.value,
    };
    if (!body.name) return formError(form, t('Komite adını yazın.', 'Enter the committee name.'), name.input);
    if (!body.adminUsername) return formError(form, t('Bir kullanıcı adı yazın (ör. kriz_masasi).', 'Enter a username (e.g. crisis_staff).'), user);
    if (!validUsername(body.adminUsername)) return formError(form, t('Kullanıcı adı 2-64 karakter olmalı; harf, rakam, _ . - kullanılabilir.', 'The username must be 2-64 characters; letters, digits, _ . - are allowed.'), user);
    if (body.adminPassword.length < 8) return formError(form, t('Şifre en az 8 karakter olmalı.', 'The password must be at least 8 characters.'), pass);
    if (body.adminPassword !== pass2.value) return formError(form, t('Şifreler eşleşmiyor.', 'The passwords do not match.'), pass2);
    if (!setupRow.hidden && !setupKey.value.trim()) return formError(form, t('Kurulum anahtarını yazın.', 'Enter the setup key.'), setupKey);
    formError(form, '');
    busy(submit, true, t('Oluşturuluyor…', 'Creating…'));
    try {
      const res = await api.createSession(body, { setupKey: setupRow.hidden ? '' : setupKey.value });
      finishCreate(res, body.name, body.adminUsername);
    } catch (err) {
      busy(submit, false);
      // 403: anahtar istendi ya da yanlis. Alan gizliyse (bilgi alinamadi, sunucu ayari degisti) simdi gorunur.
      if (err && err.status === 403) {
        const info = await fetchServerInfo({ fresh: true });
        if (info && info.setupKeyRequired === true) {
          const wasHidden = setupRow.hidden;
          showSetupKey();
          return formError(form, wasHidden ? t('Bu sunucu komite açmak için kurulum anahtarı istiyor.', 'This server needs a setup key to open a committee.') : errMessage(err), setupKey);
        }
      }
      formError(form, errMessage(err));
    }
  });
  return el('section.card.card-create', {},
    el('div.card-kicker', {}, t('KRİZ MASASI', 'CRISIS STAFF')),
    el('h2', {}, t('Yeni oturum oluştur', 'Create a new session')),
    el('p.card-lead', {}, t('Boş bir haritayla başlarsınız. Katmanları, işaretleri ve tarafları siz eklersiniz.',
      'You start with an empty map. You add the layers, markers and parties.')),
    form);
}

function joinCard(prefill = null) {
  const params = new URLSearchParams(location.search);
  const startCode = (prefill && prefill.code) || params.get('code') || '';
  const code = el('input.input.mono.code-input', {
    name: 'code', maxlength: JOIN_CODE_INPUT_MAX, placeholder: 'K7P2QXM4', autocomplete: 'off', spellcheck: 'false', lang: 'en',
    'aria-label': t('Oturum kodu', 'Session code'),
    value: startCode.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12),
  });
  const lookup = el('small.hint.lookup', { 'aria-live': 'polite' });
  const user = el('input.input', { name: 'user', maxlength: 64, autocomplete: 'username', spellcheck: 'false', value: (prefill && prefill.username) || '' });
  const pass = el('input.input', { name: 'pass', type: 'password', maxlength: 200, autocomplete: 'current-password' });
  const submit = el('button.btn.primary.block.lg', { type: 'submit' }, t('Oturuma katıl', 'Join session'));
  let lookupSeq = 0;
  const doLookup = ui.debounce(async () => {
    const c = code.value.trim();
    const seq = ++lookupSeq;
    if (!joinCodeLookupWanted(c)) { lookup.textContent = ''; lookup.className = 'hint lookup'; return; }
    try {
      const r = await api.lookup(c);
      if (seq !== lookupSeq) return;
      lookup.textContent = t('Oturum: {name}', 'Session: {name}', { name: pick(r, 'name') });
      lookup.className = 'hint lookup ok';
    } catch (e) {
      if (seq !== lookupSeq) return;
      lookup.textContent = e && (e.status === 410 || e.status === 423) ? errMessage(e) : t('Bu kodla bir oturum bulunamadı.', 'No session was found with this code.');
      lookup.className = 'hint lookup bad';
    }
  }, 350);
  code.addEventListener('input', () => {
    const pos = code.selectionStart;
    code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    try { code.setSelectionRange(pos, pos); } catch { /* bazi tarayicilar */ }
    doLookup();
  });
  if (code.value) doLookup();
  const form = el('form.card-form', { novalidate: true },
    field(t('Oturum kodu', 'Session code'), code, ''), lookup,
    field(t('Kullanıcı adı', 'Username'), user),
    field(t('Şifre', 'Password'), pass),
    el('div.form-actions', {}, submit));
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = { code: code.value.trim(), username: user.value.trim(), password: pass.value };
    if (!body.code) return formError(form, t('Oturum kodunu girin.', 'Enter the session code.'), code);
    if (!body.username || !body.password) return formError(form, t('Kullanıcı adı ve şifre gerekli.', 'Username and password are required.'), body.username ? pass : user);
    formError(form, '');
    busy(submit, true, t('Bağlanılıyor…', 'Connecting…'));
    try {
      // Kalabalik tarafin ayni anda girisi: sunucu yogunsa sirada bekler, kendiliginden yeniden dener
      const res = await loginWithRetry(body, {
        onWait: () => { submit.textContent = t('Sırada bekleniyor…', 'Waiting in line…'); },
      });
      saveAuth({ token: res.token, sessionId: res.sessionId, code: res.code, profileId: res.profile && res.profile.id, sessionName: res.sessionName });
      rememberSession({
        code: String(res.code || body.code).toUpperCase(), sessionId: res.sessionId, name: res.sessionName || '',
        username: body.username, role: res.profile && res.profile.role, profileId: res.profile && res.profile.id, token: res.token,
      });
      startConnection(res.token);
    } catch (err) {
      formError(form, errMessage(err));
      busy(submit, false);
    }
  });
  const card = el('section.card.card-join', {},
    el('div.card-kicker', {}, t('DELEGE / GÖZLEMCİ', 'DELEGATE / OBSERVER')),
    el('h2', {}, t('Oturuma katıl', 'Join a session')),
    el('p.card-lead', {}, t('Kriz Masasının verdiği oturum kodu, kullanıcı adı ve şifreyle girin.',
      'Sign in with the session code, username and password given by the Crisis Staff.')),
    form);
  // davet baglantisiyla (?code=) gelen delege dogrudan kullanici adina yazar (deneyim D-13)
  if (prefill || params.get('code')) setTimeout(() => { if (card.isConnected) (user.value ? pass : user).focus(); }, 60);
  return card;
}

function recentSection() {
  const list = loadRecent();
  if (!list.length) return null;
  const grid = el('div.recent-grid');
  for (const entry of list) {
    const live = !!entry.token;
    const open = () => {
      if (live) {
        saveAuth({ token: entry.token, sessionId: entry.sessionId, code: entry.code, profileId: entry.profileId, sessionName: entry.name });
        startConnection(entry.token);
      } else {
        renderLanding({ prefill: { code: entry.code, username: entry.username } });
      }
    };
    const forget = el('button.icon-btn.recent-x', {
      type: 'button', title: t('Bu tarayıcıdan unut', 'Forget on this browser'), 'aria-label': t('Bu tarayıcıdan unut', 'Forget on this browser'),
      onclick: (e) => { e.stopPropagation(); removeRecent(entry); renderLanding(); },
    }, svgIcon('x'));
    grid.append(el('div.recent-card', {
      role: 'button', tabindex: '0',
      title: live ? t('Tek tıkla devam et', 'Continue with one click') : t('Şifreyle yeniden giriş', 'Sign in again with the password'),
      onclick: open,
      onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } },
    },
    el('div.recent-top', {},
      el('span.recent-name', {}, entry.name || t('(adsız oturum)', '(untitled session)')),
      forget),
    el('div.recent-meta', {},
      el(`span.role-badge.role-${entry.role || 'delegate'}`, {}, roleBadgeText(entry.role)),
      el('span', {}, `@${entry.username}`),
      el('span.mono.recent-code', {}, entry.code)),
    el('div.recent-foot', {},
      el('span.muted', {}, entry.lastUsed ? t('Son giriş: {when}', 'Last used: {when}', { when: dateShort(entry.lastUsed) }) : ''),
      el('span.recent-go', {}, live ? t('Devam et →', 'Continue →') : t('Giriş yap →', 'Sign in →')))));
  }
  // Ortak bilgisayar uyarisi (M Y7): cikis yapilmadan kapatilan oturum bu kartla tek tikla acilir
  const section = el('section.recent', {},
    el('h2.recent-title', {}, t('Kaldığınız yerden devam edin', 'Pick up where you left off')),
    el('p.recent-lead', {}, t('Bu tarayıcıda girdiğiniz oturumlar. Harita sunucuda saklanır; günler sonra da açabilirsiniz.',
      'Sessions you opened in this browser. The map is kept on the server; you can reopen it days later.')),
    grid,
    el('p.recent-warn', {}, svgIcon('key'), el('span', {}, t('Ortak bir bilgisayardaysanız işiniz bitince hesap menüsünden "Çıkış yap"ı seçin; çıkış yapılmayan oturum burada tek tıkla açılır.',
      'On a shared computer, choose "Sign out" in the account menu when you finish; a session left signed in opens here with one click.'))));
  probeRecent(list, grid, section);
  return section;
}

// SPEC-v7 2: arsivlenen ya da silinen komitenin karti kalkar. Sunucu kodu bilmiyorsa (404) ya da kod artik baska bir
// oturumundaysa kart bu tarayicidan unutulur. Ag hatasi ya da sinir (429) karti silmez.
function probeRecent(list, grid, section) {
  const cards = [...grid.children];
  list.forEach((entry, i) => {
    const card = cards[i];
    fetch(`/api/lookup?code=${encodeURIComponent(entry.code)}`, { headers: { Accept: 'application/json' } })
      .then(async (res) => {
        let gone = res.status === 404;
        if (res.ok && entry.sessionId) {
          const data = await res.json().catch(() => null);
          if (data && data.sessionId && data.sessionId !== entry.sessionId) gone = true;
        }
        if (!gone) return;
        removeRecent(entry);
        if (card) card.remove();
        if (!grid.children.length) section.remove();
      })
      .catch(() => { /* sunucuya ulasilamadi: kart kalir */ });
  });
}

// Devam kartlari varken iki form tek kartta sekmeli durur: ilk ekran kaydirmadan sigsin (T16)
// Donen delege varsayilan olarak "Katil" sekmesini gorur (gece 9 Kas D1): en son kullanilan kart Kriz Masasi degilse.
// Sekmeler ok tuslari ve Home/End ile gezilir, panel sekmeye bagli (D2).
function tabbedCards(prefill) {
  const params = new URLSearchParams(location.search);
  let active = defaultLandingTab(loadRecent(), { prefill: !!prefill, code: !!params.get('code') });
  const panes = { create: createCard(), join: joinCard(prefill) };
  const tabs = el('div.landing-tabs', { role: 'tablist', 'aria-label': t('Oturum', 'Session') });
  const host = el('div.landing-tabpane', { role: 'tabpanel', id: 'landing-tabpane' });
  const paint = (focus = false) => {
    clear(tabs);
    for (const [key, text] of [['create', t('Yeni oturum', 'New session')], ['join', t('Oturuma katıl', 'Join a session')]]) {
      const on = active === key;
      tabs.append(el(`button.landing-tab${on ? '.on' : ''}`, {
        type: 'button', role: 'tab', id: `landing-tab-${key}`, dataset: { tab: key },
        'aria-selected': on ? 'true' : 'false', 'aria-controls': 'landing-tabpane', tabindex: on ? '0' : '-1',
        onclick: () => { active = key; paint(true); },
      }, text));
    }
    host.setAttribute('aria-labelledby', `landing-tab-${active}`);
    clear(host);
    host.append(panes[active]);
    if (focus) { const b = tabs.querySelector(`[data-tab="${active}"]`); if (b) b.focus(); }
  };
  ui.wireTablist(tabs, (tab) => { active = tab.dataset.tab; paint(true); });
  paint();
  return el('div.landing-tabbed', {}, tabs, host);
}

// Yeni komite kuruldu ve jeton geldi (komite acma; SPEC-v17 A: sablondan kurulan komite de jetonla doner): giris
// bilgisi saklanir, son oturumlara yazilir ve katilim kodu gosterilir. name: komite adi, username: Kriz Masasi hesabi.
function finishCreate(res, name, username) {
  saveAuth({ token: res.token, sessionId: res.sessionId, code: res.code, profileId: res.profile && res.profile.id, sessionName: res.sessionName || name });
  rememberSession({ code: res.code, sessionId: res.sessionId, name, username, role: 'admin', profileId: res.profile && res.profile.id, token: res.token });
  showCodeReveal(res, name);
}

async function openProjectImport() {
  try {
    const mod = await import('./io/project.js');
    const res = await mod.importProjectDialog();
    // SPEC-v17 2.2: donus jeton tasiyorsa (sablondan kurulan komite) komite acmadaki gibi girilir. Tam proje dosyasi jeton dondurmez.
    if (res && res.token) {
      finishCreate(res, res.sessionName || res.sessionNameEn || res.name || '', (res.profile && res.profile.username) || '');
    } else if (res && res.code) renderLanding({ prefill: { code: res.code } }); // yeni kod katilma kutusunda hazir, odak kullanici adinda (v49 P-7)
  } catch (e) {
    console.error(e);
    toast(t('Proje içe aktarılamadı: {m}', 'The project could not be imported: {m}', { m: errMessage(e) }), 'error', 6000);
  }
}

// SPEC-v7 2: arsivdeki komiteyi Kriz Masasi bilgileriyle geri getirir (POST /api/sessions/unarchive)
async function openArchivedDialog() {
  const code = el('input.input.mono.code-input', {
    maxlength: JOIN_CODE_INPUT_MAX, placeholder: 'K7P2QXM4', autocomplete: 'off', spellcheck: 'false', lang: 'en',
  });
  code.addEventListener('input', () => { code.value = code.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  const user = el('input.input', { maxlength: 64, autocomplete: 'username', spellcheck: 'false' });
  const pass = el('input.input', { type: 'password', maxlength: 200, autocomplete: 'current-password' });
  const err = el('div.form-error', { role: 'alert', hidden: true });
  const body = el('form.stack.archive-open', { novalidate: true },
    el('p.muted.small', {}, t('Arşivlenen komite sunucuda durur ama kodu çalışmaz. Komitenin eski kodunu ve Kriz Masası kullanıcı adı ile şifresini girin; komite yeniden açılır ve taraflar eski bilgileriyle girebilir.',
      'An archived committee stays on the server but its code does not work. Enter the committee\'s old code and the Crisis Staff username and password; the committee opens again and the parties can sign in with their old details.')),
    field(t('Oturum kodu', 'Session code'), code),
    field(t('Kriz Masası kullanıcı adı', 'Crisis Staff username'), user),
    field(t('Şifre', 'Password'), pass),
    err);
  body.addEventListener('submit', (e) => {
    e.preventDefault();
    const btn = body.closest('.modal') && body.closest('.modal').querySelector('.modal-foot .btn.primary');
    if (btn) btn.click();
  });
  const showErr = (msg, input) => {
    err.textContent = msg;
    err.hidden = !msg;
    if (input) input.focus();
    return false;
  };
  const res = await ui.modal({
    title: t('Arşivdeki komiteyi aç', 'Open an archived committee'),
    body,
    onOpen: () => setTimeout(() => code.focus(), 30),
    actions: [
      { label: t('Vazgeç', 'Cancel'), value: null },
      {
        label: t('Komiteyi aç', 'Open the committee'),
        kind: 'primary',
        onClick: async () => {
          const payload = { code: code.value.trim(), username: user.value.trim(), password: pass.value };
          if (!payload.code) return showErr(t('Oturum kodunu girin.', 'Enter the session code.'), code);
          if (!payload.username || !payload.password) return showErr(t('Kullanıcı adı ve şifre gerekli.', 'Username and password are required.'), payload.username ? pass : user);
          showErr('');
          try {
            const r = await fetch('/api/sessions/unarchive', {
              method: 'POST',
              headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
              body: JSON.stringify(payload),
            });
            const data = await r.json().catch(() => null);
            if (!r.ok) return showErr(data && data.error ? errorText(data) : t(`Sunucu hatası (${r.status})`, `Server error (${r.status})`), pass);
            return data;
          } catch (e) {
            return showErr(errMessage(e));
          }
        },
      },
    ],
  });
  if (!res || !res.token) return;
  saveAuth({ token: res.token, sessionId: res.sessionId, code: res.code, profileId: res.profile && res.profile.id, sessionName: res.sessionName });
  rememberSession({
    code: String(res.code || '').toUpperCase(), sessionId: res.sessionId, name: res.sessionName || res.sessionNameEn || '',
    username: res.profile ? res.profile.username : user.value.trim(), role: res.profile && res.profile.role, profileId: res.profile && res.profile.id, token: res.token,
  });
  toast(t('Komite arşivden geri getirildi. Katılım kodu: {code}', 'The committee was brought back from the archive. Join code: {code}', { code: res.code }), 'ok', 7000);
  startConnection(res.token);
}

// Devam karti yokken iki kart: telefonda (alt alta) Katil once gelir (shell.js landingCardOrder, v34). Sira cizimde
// secilir; sonradan ekran donerse kartlar yer degistirmez (yazilan alan odagini kaybetmesin).
function stackedCards(prefill) {
  let stacked = false;
  try { stacked = window.matchMedia(LANDING_STACK_QUERY).matches; } catch { /* eski tarayici: masaustu sirasi */ }
  const make = { create: () => createCard(), join: () => joinCard(prefill) };
  return el('div.landing-cards', {}, ...landingCardOrder({ stacked }).map((k) => make[k]()));
}

export function renderLanding({ prefill = null } = {}) {
  const root = $('#screen-landing');
  clear(root);
  $('#screen-app').hidden = true;
  root.hidden = false;
  setDocTitle({ inApp: false, count: 0 });
  const hero = el('header.landing-hero', {},
    logo('big'),
    el('h1.brand-title', {}, 'ZORBY MAP'),
    el('p.brand-sub', {}, t('Model BM kriz komiteleri için ortak harita', 'A shared map for Model UN crisis committees')),
    el('ul.brand-tags', {},
      el('li', {}, t('Gerçek zamanlı ortak harita', 'Real-time shared map')),
      el('li', {}, t('Savaş sisi görünürlüğü', 'Fog-of-war visibility')),
      el('li', {}, t('Google My Maps içe aktarma', 'Google My Maps import'))));
  const recent = recentSection();
  const cards = recent ? tabbedCards(prefill) : stackedCards(prefill);
  const foot = el('footer.landing-foot', {},
    el('div.landing-foot-actions', {},
      el('button.btn.ghost', { type: 'button', onclick: openProjectImport }, svgIcon('upload'),
        ` ${t('Proje dosyasından aç (.zorby / .json)', 'Open from project file (.zorby / .json)')}`),
      el('button.btn.ghost', { type: 'button', onclick: openArchivedDialog }, svgIcon('restore'),
        ` ${t('Arşivdeki komiteyi aç', 'Open an archived committee')}`)),
    el('p.landing-note', {}, t('Model BM kriz komiteleri için eğitsel bir simülasyon aracı. Haritadaki tüm içerik kurgusaldır.',
      'An educational simulation tool for Model UN crisis committees. All content on the map is fictional.')));
  const tools = el('div.landing-tools', {}, themeButton(), langSwitch());
  const inner = recent
    ? el('div.landing-inner.has-recent', {}, hero, el('div.landing-split', {}, recent, el('div.landing-stage', {}, cards)), foot)
    : el('div.landing-inner', {}, hero, el('div.landing-stage', {}, cards), foot);
  const closed = takeClosedReason();
  if (closed) hero.after(el('p.landing-closed', { role: 'status' }, kickedText(closed)));
  root.append(landingBackground(), tools, inner);
}

// Davet adresi blogu (M Y1 / T1): once genel adres (tunel) ya da Wi-Fi adresi buyuk puntoyla, kopyala
// dugmesi onu kopyalar; localhost yalniz kucuk "bu bilgisayar" satiri.
// withQr (SPEC-v14 5.2): QR figuru canli bolgenin (box) icine degil ardina girer; sarmalayici bu yeri garanti eder.
export function joinAddressBlock(code, { onReady, withQr = true } = {}) {
  const box = el('div.join-addr', { 'aria-live': 'polite' }, el('div.join-addr-main.muted', {}, t('Adres hazırlanıyor…', 'Preparing the address…')));
  const wrap = withQr ? el('div.qr-wrap', {}, box) : null;
  // Sunucu yeniden baslayinca tunel adresi degisir: davet her acilista tazelenir (v3fix dogrulama M Y-c)
  joinInfo({ fresh: true }).then((info) => {
    clear(box);
    const main = joinUrl(info.primary, code);
    const kindText = {
      public: t('İnternet adresi: delegeler her yerden açabilir', 'Internet address: delegates can open it from anywhere'),
      lan: t('Aynı Wi-Fi ağındaki cihazlar için', 'For devices on the same Wi-Fi network'),
      page: t('Delegeler bu adresi açar', 'Delegates open this address'),
      local: t('Yalnız bu bilgisayarda açılır: ağ adresi bulunamadı', 'Opens only on this computer: no network address was found'),
    }[info.primaryKind];
    box.append(
      el('div.join-addr-kind', {}, kindText),
      el('div.join-addr-main', {}, el('span.join-url', {}, main)));
    for (const other of info.others) {
      box.append(el('div.join-addr-alt', {}, t('Başka ağ adresi: ', 'Other network address: '), el('span', {}, joinUrl(other, code))));
    }
    if (info.local) {
      box.append(el('div.join-addr-local', {}, t('Bu bilgisayar: ', 'This computer: '), el('span', {}, joinUrl(info.local, code))));
    }
    if (info.primaryKind === 'local') {
      box.append(el('p.join-addr-warn', {}, t('Delegeler başka cihazdan girecekse sunucuyu aynı Wi-Fi ağına bağlı bir bilgisayarda açın ya da tünel adresi kullanın.',
        'If delegates join from other devices, run the server on a computer on the same Wi-Fi network or use a tunnel address.')));
    }
    if (withQr) attachInviteQr(box, info, code);
    if (onReady) onReady(main);
  });
  return wrap || box;
}

export function joinCopyText(code, url) {
  return t('Zorby Map oturum kodu: {code}\nAdres: {url}', 'Zorby Map session code: {code}\nAddress: {url}', { code, url });
}

function showCodeReveal(res, fallbackName) {
  const stage = $('#screen-landing .landing-stage');
  if (!stage) return;
  const recent = $('#screen-landing .recent');
  if (recent) recent.remove();
  clear(stage);
  const code = res.code || '';
  let shareUrl = `${location.origin}/?code=${encodeURIComponent(code)}`;
  const shownName = res.sessionName || fallbackName;
  const letters = el('div.code-big', { 'aria-label': t('Katılım kodu {code}', 'Join code {code}', { code }) },
    ...[...code].map((ch, i) => el('span', { style: { animationDelay: `${i * 70}ms` } }, ch)));
  const toMap = el('button.btn.primary.lg', { type: 'button', onclick: () => { lsSet(LS_LEFT_TAB, 'layers'); startConnection(res.token); } }, t('Haritayı aç →', 'Open the map →'));
  const go = el('button.btn.lg', { type: 'button', onclick: () => { lsSet(LS_LEFT_TAB, 'profiles'); ctx.partiesFirst = true; startConnection(res.token); } }, t('Önce tarafları ekle', 'Add the parties first'));
  stage.append(el('section.card.code-reveal', {},
    el('div.card-kicker.ok', {}, t('OTURUM HAZIR', 'SESSION READY')),
    el('h2', {}, shownName || t('Kriz oturumu', 'Crisis session')),
    el('p.card-lead', {}, t('Katılım kodu', 'Join code')),
    letters,
    el('p.reveal-msg', {}, t('Delegelere bu kodu verin. Tarafları (bakanlık, meclis, ordu) "Taraf ekle" ile eklersiniz: adını yazmanız yeter, girişi ve ordusu birlikte hazırlanır; o tarafın bütün delegeleri aynı bilgilerle girer. Kod ve adres her zaman üst bardaki "Davet et" düğmesinde.',
      'Give this code to the delegates. You add the parties (a ministry, assembly or army) with "Add party": its name is enough, and its sign-in and army are prepared together; all of that party\'s delegates sign in with the same details. The code and address are always under "Invite" in the top bar.')),
    joinAddressBlock(code, { onReady: (u) => { shareUrl = u; } }),
    el('div.reveal-row', {},
      el('button.btn.sm', {
        type: 'button',
        onclick: async () => {
          const ok = await copyText(joinCopyText(code, shareUrl));
          toast(ok ? t('Kod ve adres kopyalandı', 'Code and address copied') : t('Kopyalanamadı', 'Could not copy'), ok ? 'ok' : 'error');
        },
      }, svgIcon('copy'), ` ${t('Kodu ve adresi kopyala', 'Copy code and address')}`)),
    el('div.form-actions', {}, go, toMap)));
  setTimeout(() => toMap.focus(), 50);
}
