// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 bildirim kolu, delege tarafi: yeni
// bultende kisa ses (Web Audio), telefonda titresim, sekme arka plandayken sistem bildirimi (service worker kaydindan,
// yoksa sayfadan), bildirime tiklayinca Gelismeler acilir ve bulten one gelir. "Bildirimler ve ses" penceresi ve
// giristen sonraki tek seferlik ipucu. Gercek store.js, ui.js, panels/updates.js ve notify.js; sahte tarayici
// v19-bildirim-ortak.js. Kriz Masasi tarafi: v19-bildirim-masa.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { installNotifyEnv, wait, toastTexts } from '../yardimcilar/v19-bildirim-ortak.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor, viewOfBulletin } from '../../shared/visibility.js';

const env = installNotifyEnv();
const { store } = await import('../../public/js/store.js');
const panel = await import('../../public/js/panels/updates.js');
const notify = await import('../../public/js/notify.js');
const core = await import('../../public/js/notify-core.js');
const { accountMenuRows } = await import('../../public/js/account-menu.js');

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
const s = newSessionData({ name: 'Guvenlik Konseyi', admin });
const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
const d2 = makeProfile({ username: 'delb', role: 'delegate', passHash: FAKE_HASH });
s.profiles.push(d1, d2);
let rev = 10;

const delegateState = () => filterStateFor(buildFullState(s), d1);
// Kriz Masasi bulten yayinlar; delegeye sunucunun suzdugu kopya gider (server/realtime.js viewerPatch ile ayni kural)
function publish(text, visibility = { mode: 'public' }) {
  const b = applyOp(s, admin, { kind: 'bulletin:add', text, visibility }).data.bulletin;
  const v = viewOfBulletin(d1, b, { canSeeItem: () => true });
  if (v) store.applyPatch({ rev: ++rev, bulletins: { upsert: [v], remove: [] } });
  return { b, v };
}
const tones = () => env.audio.oscillators.length;
const T = { timeout: 20000 };
const lastDialog = () => env.modalRoot.all().filter((x) => x.classList.contains('nt-dialog')).at(-1);
const closeLast = () => lastDialog().all().find((x) => x.tagName === 'BUTTON' && x.textContent === 'Kapat' && x.parentNode.classList.contains('modal-foot'));
const opened = [];
store.on('openLeftTab', (k) => opened.push(k));

store.setState(delegateState());
panel.initUpdatesPanel();
// zamanlanmis ipucu (2,6 sn) yuk altinda baska bir testin bildirim sayisina karismasin: ipucu son testte elle denenir
notify.initNotify({});
store.setState(delegateState()); // uygulamadaki gibi: tam durum panelden sonra da gelir

test('baglam notu ve kaynak sozlesmeleri: modul satiri, css baglantisi, iki dil, em dash yok, ses dosyasi yok', T, () => {
  for (const f of ['public/js/notify.js', 'public/js/notify-core.js', 'public/sw.js']) {
    const src = read(f);
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, f);
    assert.equal(src.includes('—'), false, `${f}: em dash`);
    assert.equal(/\.(mp3|wav|ogg|m4a)\b/i.test(src), false, `${f}: ses dosyasi`);
    assert.equal(/\bfetch\(|XMLHttpRequest|sendBeacon/.test(src), false, `${f}: aga cikmaz`);
  }
  assert.match(read('public/js/main-panels.js'), /\{ key: 'notify', path: '\.\/notify\.js', fn: 'initNotify', label: \['Bildirimler ve ses', 'Notifications and sound'\] \}/);
  const html = read('public/index.html');
  const a = html.indexOf('<link rel="stylesheet" href="/css/notify.css">');
  assert.ok(a > 0 && a < html.indexOf('<link rel="stylesheet" href="/css/print.css">'), 'print.css en sonda kalir');
  assert.match(read('public/css/notify.css'), /^\/\* Nomos: /);
  // arayuz metinleri t('tr', 'en') ile
  const src = read('public/js/notify.js');
  for (const m of src.matchAll(/\bt\('([^']*)'(?:,\s*'([^']*)')?/g)) assert.ok(m[2] !== undefined, `tek dilli metin: ${m[1]}`);
});

test('ilk etkilesimden once ses calmaz; ilk dokunusta AudioContext acilir, sonraki bultende kisa ton calar', T, async () => {
  assert.equal(env.audio.contexts.length, 0, 'giristen once ses baglami yok');
  publish('Birinci bulten');
  assert.ok(toastTexts(env.toasts).includes('Yeni bülten: Birinci bulten'), 'sayfa ici bildirim bugunku gibi');
  assert.equal(tones(), 0, 'etkilesim yokken ton yok');
  assert.ok(env.docListeners.pointerdown && env.docListeners.keydown && env.docListeners.touchend, 'ilk dokunus dinleyicileri');
  env.fireDoc('pointerdown');
  assert.equal(env.audio.contexts.length, 1);
  assert.equal(env.audio.contexts[0].state, 'running');
  notify.resetNotifyForTest();
  publish('Ikinci bulten');
  await wait(5);
  assert.equal(tones(), core.TONE.length, 'iki notali kisa ton');
  assert.deepEqual(env.audio.oscillators.map((o) => o.frequency.value), core.TONE.map((n) => n.f));
  assert.deepEqual(env.vibs, [core.VIBRATE_PATTERN], 'telefonda titresim (sayfa gorunurken)');
  // sayfa ve pencere odakta: sistem bildirimi yok
  assert.equal(env.notes.page.length + env.sw.posted.length + env.sw.regShown.length, 0);
  // ayni sekmede ust uste calmaz
  publish('Hemen arkasindan');
  await wait(5);
  assert.equal(tones(), core.TONE.length, 'kisa aralikta ikinci ton yok');
});

test('izin verilmis, service worker yok (Firefox gizli pencere gibi): sekme arkadayken sayfa bildirimi; tiklayinca bulten acilir', T, async () => {
  globalThis.Notification.permission = 'granted';
  env.sw.ready = false;
  env.page.visible = false;
  env.page.focused = false;
  notify.resetNotifyForTest();
  const vibBefore = env.vibs.length;
  const { b } = publish('ARKA PLAN METNI');
  await wait(5);
  assert.equal(env.notes.page.length, 1);
  const n = env.notes.page[0];
  assert.equal(n.title, 'Nomos · Guvenlik Konseyi');
  assert.equal(n.opts.body, 'Yeni bülten var. Açmak için bildirime dokunun.');
  assert.equal(n.opts.tag, `nomos-bulletin-${s.id}`);
  assert.equal(JSON.stringify(n.opts).includes('ARKA PLAN'), false, 'bulten metni bildirime girmez');
  assert.equal(env.vibs.length, vibBefore, 'gizli sekmede navigator.vibrate cagrilmaz');
  assert.equal(tones(), core.TONE.length * 2, 'ses arka planda da calar');
  // tikla: pencere odaklanir, Gelismeler acilir, kart one gelir
  env.page.visible = true;
  env.page.focused = true;
  n.onclick({ preventDefault() {} });
  await wait(80);
  assert.equal(n.closed, true);
  assert.ok(globalThis.focusCalls >= 1, 'window.focus');
  assert.equal(opened.at(-1), 'updates');
  const card = env.panel.all().find((x) => x.tagName === 'ARTICLE' && x.dataset.id === b.id);
  assert.ok(card, 'kart cizildi');
  assert.equal(globalThis.document.activeElement, card, 'odak karta');
  assert.ok(card.classList.contains('upd-flash'), 'kisa vurgu');
  assert.ok(card.scrolledIntoView >= 1);
  // akis her yamada bastan kurulur: vurgu suresince gelen yamadan sonra yeni kart da isaretli, odak ona gecer
  publish('ARKASINDAN GELEN');
  await wait(120); // panel cizimi 40 ms sonra (scheduleRender)
  const card2 = env.panel.all().find((x) => x.tagName === 'ARTICLE' && x.dataset.id === b.id);
  assert.ok(card2 && card2 !== card, 'kart yeniden kuruldu');
  assert.ok(card2.classList.contains('upd-flash'), 'vurgu yeniden cizimde kalir');
  assert.equal(globalThis.document.activeElement, card2, 'odak yeni karta');
});

test('"Bildirimler ve ses" penceresi: izin iste dugmesi izin sorar ve isciyi kaydeder; durum yazisi; tercihler bu tarayicida', T, async () => {
  globalThis.Notification.permission = 'default';
  const rows = accountMenuRows('view', { admin: false, viewing: false, presenting: false, connected: true });
  const row = rows.find((r) => r && r.label === 'Bildirimler ve ses…');
  assert.ok(row, JSON.stringify(rows.map((r) => r && r.label)));
  assert.equal(row.icon, 'bell');
  const p = notify.openNotifyDialog();
  await wait(5);
  const box = lastDialog();
  assert.ok(box, 'pencere acildi');
  const status = box.all().find((x) => x.classList.contains('nt-status'));
  assert.equal(status.getAttribute('role'), 'status');
  assert.match(status.textContent, /izin/i);
  const ask = box.all().find((x) => x.classList.contains('nt-ask'));
  assert.ok(ask && !ask.hidden, 'izin iste dugmesi');
  for (const fn of ask.listeners.click) await fn({});
  await wait(10);
  assert.equal(env.notes.asked, 1);
  assert.deepEqual(env.sw.registered, [['/sw.js', { scope: '/' }]], 'isci yalniz izinden sonra kaydedilir');
  assert.match(status.textContent, /açık/);
  assert.ok(env.sw.started >= 1 || (env.sw.listeners.message || []).length >= 1, 'isci mesajlari dinlenir');
  // ses kapat: depoya yazilir
  const sound = box.all().find((x) => x.tagName === 'INPUT' && x.classList.contains('nt-sound'));
  sound.checked = false;
  for (const fn of sound.listeners.change) fn({ target: sound });
  assert.equal(core.readPrefs(globalThis.localStorage).sound, false);
  const vib = box.all().find((x) => x.tagName === 'INPUT' && x.classList.contains('nt-vibrate'));
  assert.ok(vib, 'titresim satiri (navigator.vibrate var)');
  // gizli veri notu ve sayfa acik kalmali notu
  const text = box.textContent;
  assert.match(text, /bülten metni yer almaz/);
  assert.match(text, /açık bir sekmede/);
  const close = closeLast();
  close.listeners.click[0]();
  await p;
  // menude ses kapali ipucu
  const row2 = accountMenuRows('view', {}).find((r) => r && r.label === 'Bildirimler ve ses…');
  assert.equal(row2.hint, 'ses kapalı');
});

test('ses kapali: ton yok, titresim ayri tercih; isci uzerinden sistem bildirimi (Android Chrome yolu), metin yok', T, async () => {
  core.writePrefs(globalThis.localStorage, { sound: false, vibrate: true, system: true });
  // izin var, isci var ama kullanici sayfaya bakiyor: sistem bildirimi yok
  env.page.visible = true;
  env.page.focused = true;
  publish('BAKARKEN GELEN');
  await wait(10);
  assert.equal(env.sw.posted.length + env.sw.regShown.length, 0, 'odaktayken sistem bildirimi yok');
  env.page.visible = false;
  env.page.focused = false;
  notify.resetNotifyForTest();
  const before = tones();
  const pageBefore = env.notes.page.length;
  const { b } = publish('ISCI METNI');
  await wait(10);
  assert.equal(tones(), before, 'ses kapali');
  assert.equal(env.notes.page.length, pageBefore, 'isci varken new Notification yok');
  assert.equal(env.sw.posted.length, 1);
  const m = env.sw.posted[0];
  assert.equal(m.type, 'nomos:notify');
  assert.equal(m.title, 'Nomos · Guvenlik Konseyi');
  assert.equal(m.options.body, 'Yeni bülten var. Açmak için bildirime dokunun.');
  assert.equal(m.options.tag, `nomos-bulletin-${s.id}`);
  assert.equal(m.options.renotify, true);
  assert.deepEqual(m.options.vibrate, [...core.VIBRATE_PATTERN], 'titresim bildirime de yazilir');
  assert.deepEqual(m.options.data, { bulletinId: b.id, sessionId: s.id });
  assert.equal(JSON.stringify(m).includes('ISCI'), false);
  // isciden gelen "bulteni ac" mesaji
  env.page.visible = true;
  env.page.focused = true;
  opened.length = 0;
  env.fireWorker({ type: 'nomos:open-bulletin', bulletinId: b.id, sessionId: s.id });
  await wait(80);
  assert.deepEqual(opened, ['updates']);
  // baska komitenin bildirimi bu sekmede bulten acmaz
  opened.length = 0;
  env.fireWorker({ type: 'nomos:open-bulletin', bulletinId: b.id, sessionId: 's_baskakomite' });
  env.fireWorker({ type: 'baska-mesaj' });
  await wait(20);
  assert.deepEqual(opened, []);
  core.writePrefs(globalThis.localStorage, { sound: true, vibrate: true, system: true });
});

test('delege yalniz kendisine gorunen bultende uyari alir: gizli bulten yamasi gelmez, tek kisilik bulten yalniz ona', T, async () => {
  notify.resetNotifyForTest();
  const before = tones();
  const toastBefore = toastTexts(env.toasts).length;
  const { v } = publish('SADECE MASA', { mode: 'admin' });
  assert.equal(v, null, 'sunucu delegeye gondermez');
  const { v: other } = publish('SADECE OBUR DELEGE', { mode: 'custom', allowedProfiles: [d2.id], allowedGroups: [] });
  assert.equal(other, null);
  await wait(5);
  assert.equal(tones(), before);
  assert.equal(toastTexts(env.toasts).length, toastBefore);
  const { v: mine } = publish('YALNIZ BANA', { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] });
  assert.ok(mine);
  await wait(5);
  assert.equal(tones(), before + core.TONE.length);
});

test('yeni bulten sayilan olay: Kriz Masasi gorunurlugu genisletince bulten delegeye ilk kez gelir ve uyari calar; metin duzeltmesi calmaz', T, async () => {
  notify.resetNotifyForTest();
  const before = tones();
  const { b, v } = publish('ONCE YALNIZ MASA', { mode: 'admin' });
  assert.equal(v, null);
  await wait(5);
  assert.equal(tones(), before);
  const opened1 = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, visibility: { mode: 'public' } }).data.bulletin;
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [viewOfBulletin(d1, opened1, { canSeeItem: () => true })], remove: [] } });
  await wait(5);
  assert.ok(toastTexts(env.toasts).includes('Yeni bülten: ONCE YALNIZ MASA'));
  assert.equal(tones(), before + core.TONE.length, 'delege icin yeni bulten');
  notify.resetNotifyForTest();
  const edited = applyOp(s, admin, { kind: 'bulletin:update', id: b.id, text: 'DUZELTILMIS METIN' }).data.bulletin;
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [viewOfBulletin(d1, edited, { canSeeItem: () => true })], remove: [] } });
  await wait(5);
  assert.equal(tones(), before + core.TONE.length, 'duzeltme yeni bulten degil');
});

test('pencerede ortam durumlari: guvensiz baglanti, iOS Safari sekmesi, desteklenmeyen tarayici, engellenmis izin', T, async () => {
  const statusOf = async () => {
    const p = notify.openNotifyDialog();
    await wait(5);
    const box = lastDialog();
    const text = box.all().find((x) => x.classList.contains('nt-status')).textContent;
    const ask = box.all().find((x) => x.classList.contains('nt-ask'));
    const close = closeLast();
    close.listeners.click[0]();
    await p;
    return { text, ask: !!(ask && !ask.hidden) };
  };
  const nav = globalThis.navigator;
  globalThis.Notification.permission = 'denied';
  let r = await statusOf();
  assert.match(r.text, /engelledi/);
  assert.equal(r.ask, false);
  globalThis.isSecureContext = false;
  r = await statusOf();
  assert.match(r.text, /https/);
  assert.match(r.text, /localhost/);
  assert.match(r.text, /ses yine çalar/);
  assert.equal(r.ask, false);
  globalThis.isSecureContext = true;
  const N = globalThis.Notification;
  delete globalThis.Notification;
  r = await statusOf();
  assert.match(r.text, /desteklemiyor/);
  nav.userAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) Safari/604.1';
  nav.platform = 'iPhone';
  r = await statusOf();
  assert.match(r.text, /ana ekran/i);
  assert.match(r.text, /ses çalmaya devam eder/);
  globalThis.Notification = N;
  nav.userAgent = 'Mozilla/5.0 (Windows NT 10.0) Chrome/131.0';
  nav.platform = 'Win32';
  globalThis.Notification.permission = 'granted';
});

test('ses satiri "Ben kimim" penceresinde (SPEC-v46 AR-20): giriste bildirim cikmaz, satir tercihi soyler', T, () => {
  assert.equal(notify.maybeShowHint, undefined);
  core.writePrefs(globalThis.localStorage, { ...core.readPrefs(globalThis.localStorage), sound: true });
  assert.match(notify.soundLine(), /Yeni bültende kısa bir ses çalar.*Bildirimler ve ses/);
  core.writePrefs(globalThis.localStorage, { ...core.readPrefs(globalThis.localStorage), sound: false });
  assert.match(notify.soundLine(), /Ses kapalı/);
  core.writePrefs(globalThis.localStorage, { ...core.readPrefs(globalThis.localStorage), sound: true });
});
