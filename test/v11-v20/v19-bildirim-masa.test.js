// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 bildirim kolu, Kriz Masasi tarafi:
// kendi gonderdigi bultende ses yok (bu sekmeden yayin; ayni profilin baska sekmesinden ya da cihazindan gelen yama),
// baska bir Kriz Masasi profilinin bulteninde ses var; yazari bilinmeyen tam durumda (yeniden baglanma) ses yok;
// sunum kipinde ve taraf gozuyle bakarken uyari yok. Gercek store.js, api.js, panels/updates.js ve notify.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installNotifyEnv, wait, toastTexts } from '../yardimcilar/v19-bildirim-ortak.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState } from '../../server/realtime.js';
import { filterStateFor } from '../../shared/visibility.js';

const env = installNotifyEnv();
const { store } = await import('../../public/js/store.js');
const core = await import('../../public/js/notify-core.js');

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
const s = newSessionData({ name: 'Kriz Masasi Testi', admin });
const admin2 = makeProfile({ username: 'masa2', role: 'admin', passHash: FAKE_HASH });
const d1 = makeProfile({ username: 'dela', role: 'delegate', passHash: FAKE_HASH });
s.profiles.push(admin2, d1);
let rev = 50;

// Sunucu sirasi (server/realtime.js): once yama (gunluk satiriyla), sonra ack
const sent = [];
globalThis.io = () => {
  const sock = {
    connected: true, auth: {},
    on() { return sock; },
    emit(ev, payload, ack) {
      if (ev !== 'op') return;
      sent.push(payload);
      const res = applyOp(s, admin, payload);
      setTimeout(() => {
        store.applyPatch({ rev: ++rev, bulletins: { upsert: [res.data.bulletin], remove: [] }, log: [res.log] });
        setTimeout(() => ack({ ok: true, data: res.data }), 20);
      }, 5);
    },
    removeAllListeners() {}, disconnect() { sock.connected = false; },
  };
  return sock;
};
const api = await import('../../public/js/api.js');
const panel = await import('../../public/js/panels/updates.js');
const notify = await import('../../public/js/notify.js');

const adminState = () => filterStateFor(buildFullState(s), admin);
const tones = () => env.audio.oscillators.length;
const T = { timeout: 20000 };
const lastDialog = () => env.modalRoot.all().filter((x) => x.classList.contains('nt-dialog')).at(-1);
const closeLast = () => lastDialog().all().find((x) => x.tagName === 'BUTTON' && x.textContent === 'Kapat' && x.parentNode.classList.contains('modal-foot'));
// Baska yerden gelen bulten: by = yazan profil
function arrive(by, text) {
  const res = applyOp(s, by, { kind: 'bulletin:add', text, visibility: { mode: 'public' } });
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [res.data.bulletin], remove: [] }, log: [res.log] });
  return res.data.bulletin;
}

store.setState(adminState());
api.connectSocket('jeton');
store.setConnected(true);
panel.initUpdatesPanel();
notify.initNotify({});
store.setState(adminState());
env.fireDoc('pointerdown'); // giris tiklamasi: ses baglami acik

test('Kriz Masasi bu sekmeden yayinlar: ne "Yeni bulten" ne ses', T, async () => {
  const area = () => env.panel.all().find((n) => n.tagName === 'TEXTAREA');
  area().value = 'KENDI BULTENIM';
  area().listeners.input.forEach((fn) => fn());
  const btn = env.panel.all().find((n) => n.tagName === 'BUTTON' && n.textContent === 'Sadece Kriz Masası için kaydet');
  assert.ok(btn);
  btn.listeners.click[0]();
  await wait(150);
  assert.equal(sent.length, 1);
  assert.equal(toastTexts(env.toasts).some((x) => x.startsWith('Yeni bülten')), false);
  assert.equal(tones(), 0);
});

test('ayni Kriz Masasi profilinin baska sekmesinden gelen bulten: sayfa ici bildirim bugunku gibi, ses yok', T, async () => {
  notify.resetNotifyForTest();
  arrive(admin, 'OTEKI SEKMEM');
  await wait(5);
  assert.ok(toastTexts(env.toasts).includes('Yeni bülten: OTEKI SEKMEM'));
  assert.equal(tones(), 0, 'kendi bulteni');
});

test('baska bir Kriz Masasi profilinin bulteni: ses var', T, async () => {
  notify.resetNotifyForTest();
  arrive(admin2, 'ESBASKANIN BULTENI');
  await wait(5);
  assert.equal(tones(), core.TONE.length);
});

// Hazir guncelleme yayini da yeni bulten sayilir (server/prepared.js prepared:publish icinde bulletin:add)
function publishPrepared(by, text) {
  const saved = applyOp(s, by, { kind: 'prepared:save', title: text, text, visibility: { mode: 'public' } });
  const pkg = saved.data.prepared || s.prepared[s.prepared.length - 1];
  const res = applyOp(s, by, { kind: 'prepared:publish', id: pkg.id, ifUpdatedAt: pkg.updatedAt });
  store.applyPatch({ rev: ++rev, bulletins: { upsert: [res.data.bulletin], remove: [] }, log: [res.log] });
}

test('hazir guncelleme yayini: kendi profilinden ses yok, baska Kriz Masasi profilinden ses var', T, async () => {
  notify.resetNotifyForTest();
  const before = tones();
  publishPrepared(admin, 'KENDI HAZIR GUNCELLEMEM');
  await wait(5);
  assert.equal(tones(), before, 'kendi yayini');
  notify.resetNotifyForTest();
  publishPrepared(admin2, 'ESBASKANIN HAZIR GUNCELLEMESI');
  await wait(5);
  assert.equal(tones(), before + core.TONE.length);
});

test('yeniden baglanma (tam durum) ile gelen bulten: yazari bilinmez, Kriz Masasinda ses yok', T, async () => {
  notify.resetNotifyForTest();
  const before = tones();
  applyOp(s, admin2, { kind: 'bulletin:add', text: 'KOPUKKEN GELEN', visibility: { mode: 'public' } });
  store.setState(adminState());
  await wait(5);
  assert.ok(toastTexts(env.toasts).includes('Yeni bülten: KOPUKKEN GELEN'));
  assert.equal(tones(), before);
});

test('sunum kipinde ve taraf gozuyle bakarken uyari yok', T, async () => {
  notify.resetNotifyForTest();
  const before = tones();
  store.presenting = true;
  arrive(admin2, 'SUNUMDA');
  await wait(5);
  store.presenting = false;
  assert.equal(tones(), before, 'sunum');
  store.setViewAs(d1.id);
  arrive(admin2, 'TARAF GOZU');
  await wait(5);
  store.setViewAs(null);
  assert.equal(tones(), before, 'taraf gozu');
  // pencerede Kriz Masasi notu
  const p = notify.openNotifyDialog();
  await wait(5);
  assert.match(env.modalRoot.textContent, /Kriz Masası kendi yayımladığı bültende ses duymaz/);
  closeLast().listeners.click[0]();
  await p;
});
