// Zorby Map: kurgusal Model BM kriz haritasi. Ust cubuk baglantilari (v19 ile public/js/main.js'ten tasindi): oturum
// adi, canli yongalar, kayit durumu, davet et, delege gozuyle bak, delegenin "Ulkem" kisayolu (SPEC-v37 1.5). Zararsiz kod.
import { store, onlinePartyCount } from './store.js';
import { op, api } from './api.js';
import * as ui from './ui.js';
import { popupMenu, closePopupMenu, copyText, svgIcon, localeCompare, promptText } from './map.js';
import { t, pick } from '/shared/i18n.js';
import { isGovKey, isStateKey } from '/shared/gov.js';
import { inParties } from '/shared/visibility.js';
import { saveStatusKind, saveAnnounceKind } from './shell.js';
import { setDocTitle } from './doctitle.js';
import { isWriteChange } from './save-track.js';
import { el, clear, toast, guard, $, WARN_SVG, roleLabel, timeHM, dateShort } from './main-common.js';
import { lockLost, selectTab } from './main-app.js';
import { joinAddressBlock, joinCopyText } from './main-landing.js';
import { exportProject, renderUserMenu } from './main-account.js';

export function updateTopbar() {
  renderSessionInfo();
  renderInvite();
  renderViewAsButton();
  renderMyCountry();
  renderUserMenu();
  updateViewAs();
  const v = store.raw;
  if (v.session) setDocTitle({ inApp: true, name: pick(v.session, 'name') });
}

function renderSessionInfo() {
  const box = $('#session-info');
  clear(box);
  const s = store.raw.session;
  if (!s) return;
  const name = pick(s, 'name') || t('(adsız oturum)', '(untitled session)');
  const canRename = store.isAdmin() && !store.isViewingAs();
  if (canRename) {
    const tip = t('Oturum adını değiştir', 'Rename the session');
    box.append(el('button.session-name.editable', { type: 'button', title: tip, onclick: renameSession },
      el('span.session-text', {}, name), svgIcon('edit', 'session-pen')));
  } else {
    box.append(el('span.session-name', { title: name }, el('span.session-text', {}, name)));
  }
  box.append(el('span.tb-dot-sep', { 'aria-hidden': 'true' }), el('button#save-status.save-status', { type: 'button', onclick: (e) => openSaveInfo(e.currentTarget) }),
    // v13 duzeltme RA-4: dugme rolu korunur; durum degisimi gorunmez ayri canli bolgede yalniz turu degisince duyurulur
    el('span#save-live.sr-only', { role: 'status' }));
  box.append(el('span#tb-live.tb-live'));
  renderSaveStatus();
  renderLiveChips();
}

// Ust cubugun ortasi (SPEC-v10 BM-10, B-23): Kriz Masasinin oturum boyunca bildigi cevrimici taraf sayisi (tik: Taraflar
// sekmesi), mevcut veriden. Yeni bilgi ya da yetki yok: delegeye cevrimici listesi gelmez (sunucu bos gonderir); taraf
// gozuyle bakarken gizli (Davet dugmesiyle ayni kural). SPEC-v36 6.6: katilim kodu ust cubukta durmaz, "Davet et"
// penceresinde buyuk yazilir ve oradan kopyalanir (ust cubuk sadelesti).
export function renderLiveChips() {
  const box = $('#tb-live');
  if (!box) return;
  clear(box);
  const raw = store.raw;
  const s = raw.session;
  if (!s || !store.isAdmin() || store.isViewingAs()) { box.hidden = true; return; }
  box.hidden = false;
  // Taraflar ozetiyle ayni tanim (onlinePartyCount): Kriz Masasi sayilmaz
  const { total, online: on } = onlinePartyCount(raw);
  const onlineText = total
    ? t('{o}/{n} çevrimiçi', '{o}/{n} online', { o: on, n: total })
    : t('Henüz taraf yok', 'No parties yet');
  const onlineTip = total
    ? t('{n} girişten {o} tanesi şu an bağlı (Kriz Masası sayılmaz). Taraflar sekmesini açar.', '{o} of {n} sign-ins are connected now (the Crisis Staff is not counted). Opens the Parties tab.', { o: on, n: total })
    : t('Taraflar sekmesini açar.', 'Opens the Parties tab.');
  box.append(el(`button.tb-chip.tb-online${on ? '.on' : ''}`, {
    type: 'button', title: onlineTip, 'aria-label': onlineTip, onclick: () => selectTab('profiles'),
  }, el('span.tb-chip-dot', { 'aria-hidden': 'true' }), el('span.tb-chip-text', {}, onlineText)));
}

async function renameSession() {
  const s = store.raw.session;
  if (!s) return;
  const cur = s.name || s.nameEn || '';
  const v = await promptText(t('Oturum adını değiştir', 'Rename the session'), {
    label: t('Komite adı', 'Committee name'), value: cur, emptyError: t('Komite adını yazın.', 'Enter the committee name.'),
  });
  if (v === null || (v === cur && !s.nameEn)) return;
  await guard(op('session:update', { patch: { name: v, nameEn: '' } }), t('Oturum adı güncellendi', 'Session name updated'));
}

// ---------------------------------------------------------------- kayit durumu (docs/SPEC-v3.md 5)

const saveState = { pending: false, lastSavedAt: 0, serverSavedAt: 0, serverReports: false, timer: 0 };

// Gelistirme plani 14: oturum dosyasinin boyutu. Sunucu her diske yazimdan sonra bayt sayisini tutar; Kriz Masasi
// 'session:info' (salt okunur, yalniz admin) ile sorar. Delegeye hic gitmez. Kayit saati ilerledikce en cok
// SIZE_POLL_MS'de bir sorulur; esik sunucudan gelir (10 MB).
const SIZE_POLL_MS = 20000;
const sizeState = { bytes: 0, warn: false, limit: 10 * 1024 * 1024, known: false, lastAsk: 0, timer: 0, asking: false };

function fmtBytes(bytes) {
  const mb = bytes / (1024 * 1024);
  const loc = t('tr-TR', 'en-GB');
  if (mb >= 1) return `${mb.toLocaleString(loc, { maximumFractionDigits: mb >= 100 ? 0 : 1 })} MB`;
  return `${Math.max(1, Math.round(bytes / 1024)).toLocaleString(loc)} KB`;
}

async function askSize() {
  if (sizeState.asking || !store.isAdmin() || !store.connected) return;
  sizeState.asking = true;
  sizeState.lastAsk = performance.now();
  try {
    const res = await op('session:info', {});
    const info = res && res.info;
    if (info && Number.isFinite(info.savedBytes)) {
      sizeState.bytes = info.savedBytes;
      if (Number.isFinite(info.warnBytes) && info.warnBytes > 0) sizeState.limit = info.warnBytes;
      sizeState.warn = !!info.warn;
      sizeState.known = info.savedBytes > 0;
      renderSaveStatus();
    }
  } catch {
    // eski sunucu op'u tanimiyor ya da baglanti koptu: boyut gosterilmez, kayit durumu eskisi gibi
  } finally {
    sizeState.asking = false;
  }
}

export function scheduleSize() {
  if (!store.isAdmin()) return;
  if (sizeState.timer) return;
  const wait = Math.max(0, sizeState.lastAsk + SIZE_POLL_MS - performance.now());
  sizeState.timer = setTimeout(() => { sizeState.timer = 0; askSize(); }, wait);
}

export function initSaveState() {
  const s = store.raw.session;
  const at = s && Number(s.savedAt);
  if (Number.isFinite(at) && at > 0) {
    saveState.serverSavedAt = at;
    saveState.lastSavedAt = at;
    saveState.serverReports = true;
  }
  renderSaveStatus();
  scheduleSize();
}

// Sunucu her degisikligi ~300 ms icinde diske yazar; yazinca admin'e session.savedAt yamasi gelir.
// Sunucu savedAt gondermiyorsa (delege ya da eski sunucu) yamanin gelis ani yazim ani sayilir.
export function trackSave(d) {
  const s = store.raw.session;
  const at = s && Number(s.savedAt);
  let confirmed = false;
  if (Number.isFinite(at) && at > saveState.serverSavedAt) {
    saveState.serverSavedAt = at;
    saveState.lastSavedAt = at;
    saveState.serverReports = true;
    confirmed = true;
  }
  // karar save-track.js isWriteChange: meta oturum yamasi ve kayit onizlemesinin adimi (R3-5) yazim degildir
  const data = isWriteChange(d, confirmed);
  if (data && !confirmed) {
    saveState.pending = true;
    clearTimeout(saveState.timer);
    saveState.timer = setTimeout(() => {
      saveState.pending = false;
      if (!saveState.serverReports) saveState.lastSavedAt = Date.now();
      renderSaveStatus();
    }, saveState.serverReports ? 6000 : 900);
  } else if (confirmed) {
    clearTimeout(saveState.timer);
    saveState.pending = false;
  }
  if (confirmed) scheduleSize();
  // tam durum ve oturum yamasi kayit hatasini (SPEC-v13 I-1) getirebilir ya da kaldirabilir
  if (data || confirmed || !d || d.full || d.session) renderSaveStatus();
}

// Kayit yongasinin saati (SPEC-v13 I-1): bugunku kayitta yalniz saat, daha eskisinde tarih de ("14 Kas 14:32")
function savedWhen(ts) {
  const d = new Date(ts);
  if (d.toDateString() === new Date().toDateString()) return timeHM(ts);
  return d.toLocaleString(t('tr-TR', 'en-GB'), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

// v13 duzeltme RA-3: disk hatasi metni ve ipucu yongada ve bilgi kutusunda ayni
function diskErrorText(saveError) {
  const last = saveError && Number(saveError.lastSavedAt) > 0 ? Number(saveError.lastSavedAt) : 0;
  return last
    ? t('Diske yazılamıyor · son kayıt {time}', 'Cannot write to disk · last saved {time}', { time: savedWhen(last) })
    : t('Diske yazılamıyor', 'Cannot write to disk');
}
function diskErrorTip() {
  return t('Sunucu değişiklikleri diske yazamıyor: disk dolu ya da veri klasörü yazılamıyor olabilir. Değişiklikler şimdilik yalnız sunucunun belleğinde; sunucu kendiliğinden yeniden deniyor. Kaybetmemek için menüden "Proje dosyasını indir" ile dosyayı indirip saklayın ve sunucuyu açan kişiye haber verin.',
    'The server cannot write changes to disk: the disk may be full or the data folder may not be writable. For now the changes are only in the server memory; the server keeps retrying by itself. To avoid losing them, use "Download project file" in the menu, keep the file, and tell the person running the server.');
}
function lockLostTip() {
  return t('Bu sunucu veri klasörünün sahibi değil; değişiklikler diske yazılmıyor. Üstteki kırmızı şeride bakın.',
    'This server does not own the data folder; changes are not saved to disk. See the red strip at the top.');
}
// v13 duzeltme RA-3: disk hatasi ve kilit kaybi dar ekranda da baglanti kopuklugundan ayrilsin (ayri simge; renk tek
// basina anlam tasimaz)
const diskIcon = () => el('span.save-warn-ico.save-disk-ico', { html: WARN_SVG, 'aria-hidden': 'true' });
let saveAnnounced = null; // RA-4: son duyurulan kayit durumu turu

// SPEC-v13 I-1: sunucu diske yazamiyor (yalniz Kriz Masasina gelir: session.saveError { since, lastSavedAt })
function currentSaveError() {
  const s = store.raw.session;
  const v = s && s.saveError;
  return v && typeof v === 'object' && store.isAdmin() ? v : null;
}

export function renderSaveStatus() {
  const btn = $('#save-status');
  if (!btn) return;
  clear(btn);
  let kind;
  let text;
  const pend = store.pendingWrites;
  const saveError = currentSaveError();
  const state = saveStatusKind({ connected: store.connected, lockLost: !!(lockLost && store.isAdmin()), saveError: !!saveError, saving: saveState.pending, pending: pend });
  if (state === 'diskError') {
    kind = 'offline';
    text = diskErrorText(saveError);
    btn.append(diskIcon());
  } else if (state === 'offline') {
    kind = 'offline';
    // gonderilemeyen yazim sayisi da gorunsun (gece 9 Kas Y1)
    text = pend.unsent + pend.waiting > 0
      ? t('Bağlantı yok · {n} değişiklik gönderilmedi', 'Offline · {n} unsent', { n: pend.unsent + pend.waiting })
      : t('Bağlantı yok', 'Offline');
    btn.append(svgIcon('cloudOff'));
  } else if (state === 'lock') {
    // sunucu veri klasorunun kilidini kaybetti: "Kaydedildi" yalan olur
    kind = 'offline';
    text = t('Diske yazılmıyor', 'Not saved to disk');
    btn.append(diskIcon());
  } else if (state === 'saving') {
    // bekleyen yazim (metin kutusu 500 ms, gonderilmeyi bekleyen cizim) varken "Kaydedildi" denmez
    kind = 'saving';
    text = t('Kaydediliyor…', 'Saving…');
    btn.append(svgIcon('sync', 'spin'));
  } else if (!saveState.serverReports && !store.isAdmin()) {
    // delegeye sunucu kayit saati gelmez: saatsiz "Kaydedildi" yerine baglanti durumu (T25)
    kind = 'saved';
    text = t('Bağlı', 'Connected');
    btn.append(svgIcon('cloudCheck'));
  } else {
    kind = 'saved';
    text = saveState.lastSavedAt ? t('Kaydedildi {time}', 'Saved {time}', { time: savedWhen(saveState.lastSavedAt) }) : t('Kaydedildi', 'Saved');
    btn.append(svgIcon('cloudCheck'));
  }
  // Oturum dosyasi 10 MB'i gecti (plan 14): "Kaydedildi" yaninda uyari; baglanti/kilit durumu onde gelir
  const bigFile = sizeState.warn && store.isAdmin() && kind !== 'offline';
  btn.append(el('span.save-text', {}, text));
  if (bigFile) {
    btn.append(el('span.save-size', {}, el('span.save-warn-ico', { html: WARN_SVG, 'aria-hidden': 'true' }), el('span.save-size-text', {}, fmtBytes(sizeState.bytes))));
  }
  btn.className = `save-status ${kind}${bigFile ? ' big-file' : ''}`;
  const bigTip = bigFile
    ? t('Oturum dosyası {size} oldu ({limit} üstü). Her kayıt sunucuyu biraz daha uzun meşgul eder ve proje dosyası büyür. Ayrıntı için tıklayın.',
      'The session file is now {size} (over {limit}). Each save keeps the server busy a little longer and the project file grows. Click for details.',
      { size: fmtBytes(sizeState.bytes), limit: fmtBytes(sizeState.limit) })
    : '';
  const tip = bigTip ? bigTip : state === 'diskError'
    ? diskErrorTip()
    : kind === 'offline' && store.connected
    ? lockLostTip()
    : kind === 'offline'
    ? t('Sunucuya bağlanılamıyor. Bağlantı gelince harita kendiliğinden tazelenir. Kutulara yazdığınız metin saklanır ve bağlantı gelince gönderilir; düzenleme araçları o zamana kadar kapalı.',
      'The server cannot be reached. The map refreshes by itself when the connection is back. Text you type in the boxes is kept and sent when the connection returns; editing tools are off until then.')
    : t('Değişiklikler sunucuda saklanıyor. Ayrıntı için tıklayın.', 'Changes are stored on the server. Click for details.');
  btn.title = tip;
  btn.setAttribute('aria-label', `${text}. ${tip}`);
  // RA-4: yalniz tur degisince (kaydedildi, disk hatasi, baglanti yok, kilit) tek cumle; ilk cizimde ve
  // Kaydediliyor/Kaydedildi dongusunde duyuru yok
  const announce = saveAnnounceKind(state);
  if (announce) {
    const live = $('#save-live');
    if (live && saveAnnounced !== null && announce !== saveAnnounced) live.textContent = text;
    saveAnnounced = announce;
  }
}

// SPEC-v23: sunucu bilgisayarindaki ikinci yedegin satirlari. Bilgi kutusu her acildiginda sorulur; klasor yolu yalniz
// sunucunun kendi bilgisayarindan acilan oturuma gelir (sunucu gondermez). Kapaliyken ve eski sunucuda satir yok.
export function localBackupLines(b) {
  if (!b || typeof b !== 'object') return [];
  if (!b.enabled) {
    if (b.noPlace) return [{ warn: true, text: t('İkinci yedek kapalı: sunucu bilgisayarında buluta eşitlenmeyen yerel bir klasör bulunamadı. Sunucunun açıldığı pencereye bakın.', 'The second backup is off: no local folder that is not synced to a cloud was found on the server computer. See the window the server was started from.') }];
    return b.misconfigured ? [{ warn: true, text: t('İkinci yedek kapalı: yedek klasörünün ayarı geçersiz. Sunucunun açıldığı pencereye bakın.', 'The second backup is off: the backup folder setting is invalid. See the window the server was started from.') }] : [];
  }
  const when = Number(b.lastAt) > 0 ? savedWhen(Number(b.lastAt)) : '';
  const out = [];
  if (b.failed) {
    const reason = t(b.failed.error || '', b.failed.errorEn || b.failed.error || '');
    if (b.failed.kind === 'partial') {
      out.push({ warn: true, text: t('İkinci yedek eksik: {reason}. Okunabilen her şey yedekte; sunucunun açıldığı pencere dosyaların adını yazar.', 'The second backup is incomplete: {reason}. Everything readable is in it; the window the server was started from names the files.', { reason }) });
    } else if (b.failed.kind === 'damaged') {
      out.push({ warn: true, text: t('İkinci yedek: {reason}.', 'Second backup: {reason}.', { reason }) });
    } else out.push({ warn: true, text: t('İkinci yedek alınamıyor: {reason}. Komiteler kaydedilmeye devam ediyor; yedek birkaç dakikada bir yeniden deneniyor.', 'The second backup cannot be taken: {reason}. Committees are still being saved; the backup is retried every few minutes.', { reason }) });
  }
  out.push({
    warn: false,
    text: b.local
      ? (when ? t('Bu bilgisayardaki son yedek: {time}', 'Last backup on this computer: {time}', { time: when }) : t('Bu bilgisayarda henüz yedek yok', 'No backup on this computer yet'))
      : (when ? t('Sunucu bilgisayarındaki son yedek: {time}', 'Last backup on the server computer: {time}', { time: when }) : t('Sunucu bilgisayarında henüz yedek yok', 'No backup on the server computer yet')),
  });
  if (b.local && b.dir) out.push({ warn: false, path: true, text: t('Yedek klasörü: {dir}', 'Backup folder: {dir}', { dir: b.dir }) });
  return out;
}

async function fillLocalBackup(box) {
  let b = null;
  try { b = await api.localBackup(); } catch { return; } // eski sunucu ya da baglanti yok: satir gosterilmez
  clear(box);
  for (const l of localBackupLines(b)) {
    box.append(el(`p.save-info-backup${l.warn ? '.warn' : ''}${l.path ? '.path' : ''}`, {},
      l.warn ? el('span.save-warn-ico', { html: WARN_SVG, 'aria-hidden': 'true' }) : null, el('span', {}, l.text)));
  }
}

function openSaveInfo(anchor) {
  // taraf gozuyle bakarken kutu o tarafin gorecegi haldedir (SPEC-v11 karar 8): yedek cumlesi, dosya boyutu ve
  // "Geçmişi aç" yok; Gecmis sekmesi kipte gizli
  const admin = store.isAdmin() && !store.isViewingAs();
  // v13 duzeltme RA-3: disk hatasinda ya da kilit kaybinda kutu "kaydedildi" demez; hatayi, ne yapilacagini ve
  // indirme dugmesini gosterir (yongadaki ipucu dokunmatik ekranda gorunmez)
  const diskErr = store.connected ? currentSaveError() : null;
  const lockOut = store.connected && !!(lockLost && store.isAdmin());
  const notSaved = !!(diskErr || lockOut);
  const lines = [
    notSaved ? (lockOut ? lockLostTip() : diskErrorTip())
      : t('Her değişiklik bir saniye içinde sunucunun diskine yazılır. Sunucu kapanıp yeniden açılsa da harita yerinde kalır.',
        'Every change is written to the server\'s disk within a second. The map stays in place even if the server is restarted.'),
    t('Devam etmek için aynı adresi açın: bu tarayıcı oturumu 30 gün hatırlar. Başka bir cihazdan oturum kodu, kullanıcı adı ve şifreyle girersiniz.',
      'To continue, open the same address: this browser remembers the session for 30 days. From another device, sign in with the session code, username and password.'),
  ];
  if (admin) {
    lines.push(t('Ayrıca 10 dakikada bir otomatik yedek alınır ve 7 gün saklanır (en yeni 10 yedek hep, bir günden uzun aradan önceki son yedek 30 gün daha kalır). Yedekler ve kayıt noktaları Geçmiş sekmesinde.',
      'An automatic backup is also taken every 10 minutes and kept for 7 days (the newest 10 always stay; the last one before a break of over a day stays 30 more days). Backups and save points are in the History tab.'));
  }
  // dosya boyutu (plan 14): bilgi her acilista tazelenir
  let sizeLine = null;
  if (admin && sizeState.known) {
    sizeLine = el(`p.save-info-size${sizeState.warn ? '.warn' : ''}`, {},
      sizeState.warn ? el('span.save-warn-ico', { html: WARN_SVG, 'aria-hidden': 'true' }) : null,
      el('span', {}, sizeState.warn
        ? t('Oturum dosyası {size}; {limit} sınırını geçti. Her kayıt sunucuyu biraz daha uzun meşgul eder, indirilen proje dosyası da büyür. Kullanılmayan büyük çizimleri (çok noktalı alanlar) ve eski çatışma raporlarını silmek dosyayı küçültür.',
          'The session file is {size}, over the {limit} mark. Each save keeps the server busy a little longer and the downloaded project file grows too. Deleting unused large drawings (areas with many points) and old battle reports makes the file smaller.',
          { size: fmtBytes(sizeState.bytes), limit: fmtBytes(sizeState.limit) })
        : t('Oturum dosyası: {size}', 'Session file: {size}', { size: fmtBytes(sizeState.bytes) })));
  }
  if (admin) askSize();
  const backupBox = admin ? el('div.save-info-backups', {}) : null;
  if (backupBox) fillLocalBackup(backupBox);
  const box = el(`div.save-info${notSaved ? '.disk-error' : ''}`, {},
    el('div.save-info-head', {}, notSaved ? diskIcon() : svgIcon(store.connected ? 'cloudCheck' : 'cloudOff'),
      el('strong', {}, notSaved
        ? (lockOut ? t('Diske yazılmıyor', 'Not saved to disk') : diskErrorText(diskErr))
        : store.connected
        ? (saveState.lastSavedAt ? t('Son kayıt: {when}', 'Last saved: {when}', { when: dateShort(saveState.lastSavedAt) }) : t('Sunucuya bağlı', 'Connected to the server'))
        : t('Bağlantı yok', 'Offline'))),
    ...lines.map((x) => el('p', {}, x)),
    backupBox,
    sizeLine,
    admin ? el('div.save-info-actions', {},
      el('button.btn.sm', {
        type: 'button',
        onclick: () => { closePopupMenu(); store.emit('openLeftTab', 'log'); },
      }, svgIcon('history'), ` ${t('Geçmişi aç', 'Open history')}`),
      notSaved ? el('button.btn.sm.primary', {
        type: 'button',
        onclick: () => { closePopupMenu(); exportProject(); },
      }, svgIcon('save'), ` ${t('Proje dosyasını indir', 'Download project file')}`) : null) : null);
  popupMenu(anchor, box, { align: 'left', className: 'wide' });
}

// ---------------------------------------------------------------- davet et

function renderInvite() {
  const box = $('#invite-container');
  if (!box) return;
  clear(box);
  const s = store.raw.session;
  if (!store.isAdmin() || store.isViewingAs() || !s || !s.code) { box.hidden = true; return; }
  box.hidden = false;
  const tip = t('Davet et: katılım kodu {code} ve adres', 'Invite: join code {code} and address', { code: s.code });
  box.append(el('button.btn.tb.invite-btn', {
    type: 'button', onclick: openInvite, title: tip, 'aria-label': tip,
  }, svgIcon('invite'), el('span.tb-label', {}, t('Davet et', 'Invite'))));
}

async function profilesModule() {
  try { return await import('./panels/profiles.js'); } catch { return null; }
}

async function openInvite() {
  if (!store.isAdmin() || store.isViewingAs()) return;
  const s = store.raw.session;
  if (!s || !s.code) return;
  const code = s.code;
  let url = `${location.origin}/?code=${encodeURIComponent(code)}`;
  const parties = store.raw.profiles.filter((p) => p.role !== 'admin').length;
  let closeModal = () => {};
  const copyBoth = async () => {
    const ok = await copyText(joinCopyText(code, url));
    toast(ok ? t('Kod ve adres kopyalandı', 'Code and address copied') : t('Kopyalanamadı', 'Could not copy'), ok ? 'ok' : 'error');
  };
  // SPEC-v36 6.6: kod ust cubuktan buraya tasindi; yalniz kodu kopyalamanin yolu da burada
  const copyCode = async () => {
    const ok = await copyText(code);
    toast(ok ? t('Kod kopyalandı: {code}', 'Code copied: {code}', { code }) : t('Kopyalanamadı', 'Could not copy'), ok ? 'ok' : 'error');
  };
  const body = el('div.invite', {},
    el('p.invite-lead', {}, t('Delegeler bu adresi açar, kodu ve taraflarına verdiğiniz kullanıcı adı ile şifreyi girer.',
      'Delegates open this address and enter the code with the username and password you gave their party.')),
    el('div.code-big', { 'aria-label': t('Katılım kodu {code}', 'Join code {code}', { code }) }, ...[...code].map((ch) => el('span', {}, ch))),
    el('div.invite-code-copy', {},
      el('button.btn.sm', {
        type: 'button', dataset: { field: 'invite.copyCode' }, onclick: copyCode,
        title: t('Yalnız kodu kopyala', 'Copy only the code'), 'aria-label': t('Kodu kopyala: {code}', 'Copy the code: {code}', { code }),
      }, svgIcon('copy'), ` ${t('Kodu kopyala', 'Copy code')}`)),
    joinAddressBlock(code, { onReady: (u) => { url = u; } }),
    el('div.invite-actions', {},
      el('button.btn.primary', { type: 'button', onclick: copyBoth }, svgIcon('copy'), ` ${t('Kodu ve adresi kopyala', 'Copy code and address')}`)),
    // tek giris yuvasi (SPEC-v11 karar 9): adres bu tarayicida acilirsa giris sorulmaz, Kriz Masasi olarak acilir
    el('p.muted.small.invite-note', {}, t('Bu adresi aynı tarayıcıda açarsanız giriş sorulmaz, yine Kriz Masası olarak girersiniz. Delege gibi denemek için gizli pencere açın ya da "Gözüyle bak"ı kullanın.',
      'If you open this address in the same browser, you are not asked to sign in and enter as the Crisis Staff again. To try it as a delegate, open a private window or use "View as".')),
    el('div.invite-parties', {},
      el('div', {},
        el('strong', {}, parties
          ? t('{n} taraf girişi var', parties === 1 ? '1 party sign-in' : '{n} party sign-ins', { n: parties })
          : t('Henüz taraf girişi yok', 'No party sign-ins yet')),
        el('p.muted.small', {}, t('Bir tarafın bütün delegeleri aynı kullanıcı adı ve şifreyle girebilir. Düzenleme izni vermedikçe yalnız görürler; hangi tarafın neyi göreceğini siz belirlersiniz.',
          'All of a party\'s delegates can sign in with the same username and password. Unless you grant editing, they can only view; you decide which party sees what.'))),
      el('div.row.wrap', {},
        el('button.btn.sm', {
          type: 'button',
          onclick: async () => { closeModal(); selectTab('profiles'); const m = await profilesModule(); if (m && m.openNewProfile) m.openNewProfile(); },
        }, svgIcon('plus'), ` ${t('Taraf ekle', 'Add party')}`),
        el('button.btn.sm', {
          type: 'button', disabled: !parties,
          onclick: async () => { closeModal(); const m = await profilesModule(); if (m && m.openCredentials) m.openCredentials(); },
        }, svgIcon('key'), ` ${t('Giriş bilgileri (yazdır)', 'Sign-in details (print)')}`))));
  await ui.modal({
    title: t('Delegeleri davet et', 'Invite the delegates'),
    body,
    onOpen: (mctx) => { closeModal = () => mctx.close(null); },
    actions: [{ label: t('Kapat', 'Close'), value: null }],
  });
}

// ---------------------------------------------------------------- "Ulkem" kisayolu (SPEC-v37 1.5)

// Delegenin kendi ulkesi: govs icinde delegasyonunda oldugu ilk kart. Delegeye giden kopyada delegation alani yoktur
// (shared/gov.js redactGov); sunucu updatedAt'i yalniz delegasyona birakir, bu yuzden delegede "bu kart benim ulkemin"
// isareti updatedAt'tir (gov-model.js summaryOf ve ecoSnapshot ayni isareti kullanir). delegation alani gelirse (eski ya da
// tam kopya) once o okunur. Kriz Masasi (taraf gozuyle bakarken de), gozlemci ve sunum izleyicisi icin ''.
export function myCountryOwner(raw = store.raw) { return myCountries(raw)[0] || ''; }
// Delegenin oynadigi butun ulkeler (bir giris birden cok delegasyonda olabilir)
export function myCountries(raw = store.raw) {
  const me = raw && raw.me;
  if (!me || me.role !== 'delegate') return [];
  return Object.entries(raw.govs && typeof raw.govs === 'object' ? raw.govs : {}).filter(([owner, card]) => {
    if (!isGovKey(owner) || !card || typeof card !== 'object') return false;
    return card.delegation && typeof card.delegation === 'object' ? inParties(card.delegation, me) : Number.isFinite(card.updatedAt);
  }).map(([owner]) => owner);
}

// Haritayi ulkeye ya da devlet ogesine getirir (var olan yardimcilar; gec yukleme: ust cubuk harita modullerini beklemez).
// Testler setMyCountryFocus ile degistirir.
let focusOwner = (owner) => {
  const load = isStateKey(owner)
    ? import('./render.js').then((m) => m.focusItem(owner))
    : import('./countries.js').then((m) => m.focusCountry(owner));
  return load.catch(() => {});
};
export function setMyCountryFocus(fn) {
  if (typeof fn === 'function') focusOwner = fn;
}

// Ulke durumu penceresini acar ve haritayi o ulkeye getirir. Pencere gov-dialog.js'in openGovDialog'u ile acilir (gec yukleme:
// pencere modulu panel kayitlarindan yuklenir, ust cubuk onu beklemez).
export async function openMyCountry(owner = myCountryOwner()) {
  if (!owner) return null;
  try { focusOwner(owner); } catch { /* odaklama yapilamadi: pencere yine acilir */ }
  const G = await import('./gov-names.js');
  return G.openGovDialog(owner);
}

let mineSig = '';
export function renderMyCountry() {
  // kutuyu buildTopbar (main-app.js) kurar ve temizler; burada yalniz kisayolun kabi basa eklenir (temizlenirse yeniden)
  const right = document.getElementById('topbar-right');
  if (!right) return;
  let box = $('#tb-mine');
  const owner = myCountryOwner();
  const sig = `${owner}|${t('tr', 'en')}`;
  if (box && sig === mineSig) return;
  mineSig = sig;
  if (!owner) {
    if (box) { clear(box); box.hidden = true; }
    return;
  }
  if (!box) {
    box = el('div#tb-mine.tb-mine');
    right.insertBefore(box, right.firstChild);
  }
  clear(box);
  box.hidden = false;
  const tip = t('Ülkem: ülke durumunu açar ve haritayı ülkenize getirir', 'My country: opens the country status and brings the map to your country');
  box.append(el('button.btn.tb.tb-mine-btn', { type: 'button', title: tip, 'aria-label': tip, onclick: () => { openMyCountry(owner).catch((e) => console.error('[ulkem] ulke durumu acilamadi', e)); } },
    svgIcon('flag'), el('span.tb-label', {}, t('Ülkem', 'My country'))));
}

// Kart yamasi (govs) ust cubugu yeniden cizdirmez (main-app.js yalniz oturum, profil, grup ve tam durumda); kisayol kendi dinler
store.on('change', (d) => { if (!d || d.full || d.govs || d.profiles || d.groups || d.session) renderMyCountry(); });
store.on('viewAs', () => renderMyCountry());

// ---------------------------------------------------------------- delege gozuyle bak

function renderViewAsButton() {
  const box = $('#viewas-container');
  if (!box) return;
  clear(box);
  if (!store.isAdmin()) { box.hidden = true; return; }
  box.hidden = false;
  const viewing = store.isOtherEye() && !store.isPresenting(); // SPEC-v17 K-2: tur onizlemesi taraf gozu degildir
  const p = viewing ? store.raw.profiles.find((x) => x.id === store.viewAsId) : null;
  const tip = viewing
    ? t('{name} gözüyle bakıyorsunuz (değiştir)', 'Viewing as {name} (change)', { name: p ? pick(p, 'displayName') : '?' })
    : t('Taraf gözüyle bak', 'View as a party');
  // genis ekranda dugme islevini metinle de soyler (SPEC-v10 BM-10); dar ekranda yalniz ikon (shell.css)
  const btn = el(`button.btn.tb.viewas-btn${viewing ? '.on' : ''}`, { type: 'button', title: tip, 'aria-label': tip, 'aria-haspopup': 'menu' },
    svgIcon('eye'), viewing && p ? el('span.tb-label', {}, pick(p, 'displayName'))
      : el('span.tb-label.viewas-idle-label', { 'aria-hidden': 'true' }, t('Gözüyle bak', 'View as')));
  btn.addEventListener('click', () => openViewAsMenu(btn));
  box.append(btn);
}

// Kimin gozuyle bakilacagi menusu. SPEC-v36 6.6: telefonda ust cubuktaki yazisiz goz dugmesi gizlidir (shell.css), ayni menu
// hesap menusundeki "Taraf gözüyle bak…" satirindan acilir (main-account.js); anchor o zaman hesap dugmesidir.
export function openViewAsMenu(anchor) {
  if (!store.isAdmin() || !anchor) return;
  const others = store.raw.profiles.filter((x) => x.role !== 'admin')
    .sort((a, b) => localeCompare(pick(a, 'displayName'), pick(b, 'displayName')));
  const items = [
    { section: t('Haritayı kimin gözüyle görmek istiyorsunuz?', 'Whose view of the map?') },
    // secince ne olacagi (SPEC-v10 BM-23)
    { note: t('Harita, seçilen tarafın gördüğü hâle gelir; bu sırada düzenleme kapalıdır.', 'The map shows only what that party sees; editing is off meanwhile.') },
    { label: t('Kendi görünümüm (Kriz Masası)', 'My own view (Crisis Staff)'), icon: 'user', checked: !store.viewAsId, onClick: () => store.setViewAs(null) },
  ];
  for (const [role, groupLabel] of [['delegate', t('Delegeler', 'Delegates')], ['observer', t('Gözlemciler', 'Observers')]]) {
    const list = others.filter((x) => x.role === role);
    if (!list.length) continue;
    items.push({ section: groupLabel, group: true });
    for (const x of list) {
      items.push({ label: pick(x, 'displayName') || x.username, hint: `@${x.username}`, title: `${pick(x, 'displayName') || x.username} (@${x.username})`, icon: 'eye', checked: store.viewAsId === x.id, onClick: () => store.setViewAs(x.id) });
    }
  }
  if (!others.length) items.push({ label: t('Henüz taraf yok', 'No parties yet'), icon: 'users', disabled: true });
  popupMenu(anchor, items, { align: 'right' });
}

// Gelistirme plani 7: kip yalniz ustteki cipten anlasilmasin. Haritanin cevresinde kalin cerceve (CSS:
// body.viewing-as #map-wrap::after) ve bandin ortasinda buyuk "Kendi gorunumume don" dugmesi. Renk anlam tasimaz:
// cerceve ve bant metin rengiyle (notr, iki temada da en yuksek karsitlik) cizilir, uyari ya da taraf rengi kullanilmaz.
export function updateViewAs() {
  const banner = $('#viewas-banner');
  // sunum kipi de "baska goz" kipidir ama kendi cikis dugmesi var: taraf bandi ve cerceve cizilmez
  const on = store.isOtherEye() && !store.isPresenting(); // SPEC-v17 K-2: tur onizlemesinde taraf bandi yok
  document.body.classList.toggle('viewing-as', on);
  if (!on) { banner.hidden = true; clear(banner); return; }
  const p = store.raw.profiles.find((x) => x.id === store.viewAsId);
  const who = p ? pick(p, 'displayName') : '?';
  const role = p ? roleLabel(p.role) : '';
  clear(banner);
  banner.setAttribute('role', 'region');
  banner.setAttribute('aria-label', t('Taraf gözüyle bakma kipi', 'View-as mode'));
  banner.append(
    el('span.viewas-text', {}, svgIcon('eye'),
      el('span', {}, t('Şu an ', 'You are now viewing as '), el('strong', {}, who),
        t(' ({role}) gözüyle bakıyorsunuz (salt okunur).', ' ({role}) (read-only).', { role }))),
    el('button.btn.viewas-back', { type: 'button', onclick: () => store.setViewAs(null) },
      svgIcon('user'), el('span', {}, t('Kendi görünümüme dön', 'Back to my view'))));
  banner.hidden = false;
}
