// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v19 bildirim kolu (22 Kasim karari: "hem
// bilgisayarda hem telefonda bildirim sesi olsun"): saf cekirdek public/js/notify-core.js. Tercihler, sistem
// bildirimi durumu, kimin uyari alacagi, bildirim metni (gizli veri yok), sekmeler arasi tek uyari, ses ve titresim
// deseni. DOM ve ag yok.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    map: m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}
globalThis.localStorage = memoryStorage({ 'zorby.lang': 'tr' });

const N = await import('../public/js/notify-core.js');
const i18n = await import('../shared/i18n.js');
const throwing = { getItem() { throw new Error('kapali'); }, setItem() { throw new Error('kapali'); }, removeItem() { throw new Error('kapali'); } };

test('tercihler: varsayilan ses, titresim ve sistem bildirimi acik; bozuk ya da kapali depo varsayilana duser', () => {
  assert.deepEqual(N.readPrefs(memoryStorage()), { sound: true, vibrate: true, system: true });
  assert.deepEqual(N.readPrefs(null), { sound: true, vibrate: true, system: true });
  assert.deepEqual(N.readPrefs(throwing), { sound: true, vibrate: true, system: true });
  assert.deepEqual(N.readPrefs(memoryStorage({ [N.PREFS_KEY]: '{bozuk' })), { sound: true, vibrate: true, system: true });
  assert.deepEqual(N.readPrefs(memoryStorage({ [N.PREFS_KEY]: '[1,2]' })), { sound: true, vibrate: true, system: true });
  // yalniz boolean alanlar okunur; tanimsiz alan varsayilan kalir
  const s = memoryStorage({ [N.PREFS_KEY]: JSON.stringify({ sound: false, vibrate: 'hayir', extra: 1 }) });
  assert.deepEqual(N.readPrefs(s), { sound: false, vibrate: true, system: true });
  const w = memoryStorage();
  assert.equal(N.writePrefs(w, { sound: false, vibrate: false, system: true, extra: 'x' }), true);
  assert.deepEqual(JSON.parse(w.getItem(N.PREFS_KEY)), { v: 1, sound: false, vibrate: false, system: true });
  assert.deepEqual(N.readPrefs(w), { sound: false, vibrate: false, system: true });
  assert.equal(N.writePrefs(throwing, { sound: true }), false);
  assert.equal(N.writePrefs(null, { sound: true }), false);
  assert.equal(N.PREFS_KEY.startsWith('zorby.'), true);
});

test('sistem bildirimi durumu: guvensiz baglanti, iOS ana ekran, desteklenmiyor, izin sor/verildi/engellendi', () => {
  const st = (o) => N.systemNoticeState({ secure: true, hasNotification: true, permission: 'default', ios: false, standalone: false, ...o });
  assert.equal(st({}), 'ask');
  assert.equal(st({ permission: 'granted' }), 'granted');
  assert.equal(st({ permission: 'denied' }), 'denied');
  assert.equal(st({ secure: false }), 'insecure', 'http yerel ag adresi: once guvensiz');
  assert.equal(st({ secure: false, ios: true, hasNotification: false }), 'insecure');
  assert.equal(st({ ios: true, hasNotification: false }), 'ios-home', 'Safari sekmesinde Notification yok');
  assert.equal(st({ ios: true, standalone: true, permission: 'granted' }), 'granted', 'ana ekran uygulamasi');
  assert.equal(st({ hasNotification: false }), 'unsupported');
  assert.equal(st({ permission: 'tuhaf' }), 'ask');
});

test('iOS ve ana ekran tespiti: iPhone, iPad (masaustu kimligiyle dokunmatik Mac), standalone', () => {
  assert.equal(N.isIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X)', platform: 'iPhone', maxTouchPoints: 5 }), true);
  assert.equal(N.isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 5 }), true, 'iPadOS');
  assert.equal(N.isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', platform: 'MacIntel', maxTouchPoints: 0 }), false, 'Mac');
  assert.equal(N.isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)', platform: 'Linux armv8l', maxTouchPoints: 5 }), false);
  assert.equal(N.isIos(null), false);
});

test('kim uyari alir: delege ve gozlemci her yeni bultende; Kriz Masasi yalniz baska profilin yazdigi bultende', () => {
  const fresh = [{ id: 'bn_aaaaaa' }];
  assert.equal(N.alertWanted({ admin: false, meId: 'p_d', fresh, logBy: null }), true);
  assert.equal(N.alertWanted({ admin: false, meId: 'p_d', fresh: [], logBy: null }), false);
  assert.equal(N.alertWanted({ admin: false, meId: 'p_d', fresh: null }), false);
  // Kriz Masasi: yamadaki gunluk satirinin yazari
  assert.equal(N.alertWanted({ admin: true, meId: 'p_km', fresh, logBy: ['p_km'] }), false, 'kendi gonderdigi (baska sekmeden) sessiz');
  assert.equal(N.alertWanted({ admin: true, meId: 'p_km', fresh, logBy: ['p_km2'] }), true, 'oteki Kriz Masasi profili');
  assert.equal(N.alertWanted({ admin: true, meId: 'p_km', fresh, logBy: null }), false, 'yazari bilinmeyen (tam durum, yeniden baglanma) sessiz');
  assert.equal(N.alertWanted({ admin: true, meId: 'p_km', fresh, logBy: [''] }), false, 'sistem satiri');
});

test('sistem bildirimi ne zaman: izin + tercih + (sekme gizli ya da pencere odakta degil)', () => {
  const p = { sound: true, vibrate: true, system: true };
  assert.equal(N.wantSystemNotice({ prefs: p, state: 'granted', hidden: true, focused: false }), true);
  assert.equal(N.wantSystemNotice({ prefs: p, state: 'granted', hidden: false, focused: false }), true, 'pencere arkada');
  assert.equal(N.wantSystemNotice({ prefs: p, state: 'granted', hidden: false, focused: true }), false, 'kullanici bakiyor');
  assert.equal(N.wantSystemNotice({ prefs: { ...p, system: false }, state: 'granted', hidden: true, focused: false }), false);
  for (const st of ['ask', 'denied', 'insecure', 'ios-home', 'unsupported']) {
    assert.equal(N.wantSystemNotice({ prefs: p, state: st, hidden: true, focused: false }), false, st);
  }
});

test('bildirim metni: yalniz komite adi ve sayi; bulten metni, gorsel adi ya da gorunurluk yok', () => {
  i18n.setLang('tr', { reload: false });
  const one = N.noticeText({ count: 1, sessionName: 'Guvenlik Konseyi' });
  assert.equal(one.title, 'Zorby Map · Guvenlik Konseyi');
  assert.equal(one.body, 'Yeni bülten var. Açmak için bildirime dokunun.');
  const many = N.noticeText({ count: 3, sessionName: '' });
  assert.equal(many.title, 'Zorby Map');
  assert.equal(many.body, '3 yeni bülten var. Açmak için bildirime dokunun.');
  // uzun komite adi kisalir
  assert.ok(N.noticeText({ count: 1, sessionName: 'x'.repeat(300) }).title.length <= 90);
  i18n.setLang('en', { reload: false });
  try {
    assert.equal(N.noticeText({ count: 1, sessionName: 'GA' }).body, 'There is a new bulletin. Tap the notification to open it.');
    assert.equal(N.noticeText({ count: 2, sessionName: 'GA' }).body, '2 new bulletins. Tap the notification to open them.');
  } finally {
    i18n.setLang('tr', { reload: false });
  }
  // girdi bulten nesnesi verilse de metne girmez (imza yalniz sayi ve komite adi alir)
  const leak = N.noticeText({ count: 1, sessionName: 'K', text: 'GIZLI', bulletins: [{ text: 'GIZLI' }] });
  assert.equal(JSON.stringify(leak).includes('GIZLI'), false);
  assert.equal(N.noticeTag('s_abc'), 'zorby-bulletin-s_abc');
  assert.equal(N.noticeTag(''), 'zorby-bulletin');
});

test('sekmeler arasi tek uyari: ayni anahtar pencere icinde bir kez; farkli anahtar ya da sure dolunca yeniden', () => {
  const s = memoryStorage();
  const key = N.alertKey({ sessionId: 's_1', meId: 'p_1', ids: ['bn_b', 'bn_a'] });
  assert.equal(key, 's_1|p_1|bn_a,bn_b', 'kimlik sirasi onemsiz');
  assert.equal(N.claimAlert(s, key, 1000), true);
  assert.equal(N.claimAlert(s, key, 2000), false, 'ikinci sekme');
  assert.equal(N.claimAlert(s, 's_1|p_2|bn_a,bn_b', 2000), true, 'baska profil (ayni tarayicida deneme)');
  assert.equal(N.claimAlert(s, key, 1000 + N.CLAIM_WINDOW_MS + 1), true, 'sure doldu');
  // depo kapaliysa her sekme kendi calar (sessiz kalmaktansa)
  assert.equal(N.claimAlert(throwing, key, 5), true);
  assert.equal(N.claimAlert(null, key, 5), true);
  // bozuk kayit
  assert.equal(N.claimAlert(memoryStorage({ [N.CLAIM_KEY]: 'x' }), key, 5), true);
});

// 1. gecis A-1: iki sekme ayni yayini ayni anda alir; localStorage sekmeler arasinda gec yayilir (birbirinin yazdigini
// gormezler). Bu yuzden her sekmeye AYRI depo verilir; tek uyariyi Web Locks (ya da yedek BroadcastChannel secimi) saglar.
function fakeLocks() {
  const held = new Set();
  return {
    held,
    request(name, opts, cb) {
      assert.equal(opts.ifAvailable, true);
      if (held.has(name)) return Promise.resolve().then(() => cb(null));
      held.add(name);
      return Promise.resolve().then(() => cb({ name })).finally(() => held.delete(name));
    },
  };
}
function channelHub(delayMs = 2) {
  const members = [];
  return {
    channel() {
      const ls = [];
      const me = {
        postMessage(d) {
          for (const m of members) if (m !== me) setTimeout(() => { for (const fn of m.ls) fn({ data: structuredClone(d) }); }, delayMs);
        },
        addEventListener(type, fn) { if (type === 'message') ls.push(fn); },
        ls,
      };
      members.push(me);
      return me;
    },
  };
}

test('A-1 sekmeler arasi tek uyari (Web Locks): ayni anda gelen yayinda iki sekmeden yalniz biri calar; kilit pencere boyunca tutulur', async () => {
  const locks = fakeLocks();
  const key = 's_1|p_1|bn_a';
  const t1 = N.createAlertClaimer({ storage: memoryStorage(), locks, windowMs: 60 });
  const t2 = N.createAlertClaimer({ storage: memoryStorage(), locks, windowMs: 60 });
  const r = await Promise.all([t1.claim(key), t2.claim(key)]);
  assert.deepEqual(r.filter(Boolean).length, 1, `tam bir sekme calar: ${r}`);
  assert.equal(await t2.claim(key), false, 'pencere icindeki gec sekme de susar');
  assert.equal(await t2.claim('s_1|p_1|bn_b'), true, 'yeni bulten yeniden calar');
  await new Promise((res) => setTimeout(res, 90));
  assert.equal(locks.held.size, 0, 'kilit pencere bitince birakilir');
});

test('A-1 sekmeler arasi tek uyari (Web Locks yok, BroadcastChannel secimi): yalniz biri calar; gec gelen sekme susar', async () => {
  const hub = channelHub();
  const key = 's_1|p_1|bn_a';
  const tabs = ['t_b', 't_a', 't_c'].map((tabId) => N.createAlertClaimer({ storage: memoryStorage(), channel: hub.channel(), tabId, electMs: 25, windowMs: 400 }));
  const r = await Promise.all(tabs.map((x) => x.claim(key)));
  assert.deepEqual(r, [false, true, false], 'en kucuk sekme kimligi kazanir, her sekme ayni sonuca varir');
  assert.equal(await tabs[2].claim(key), false, 'calindi duyurusunu goren gec sekme susar');
  // ne kilit ne kanal: her sekme kendi calar (sessiz kalmaktansa)
  const lone = N.createAlertClaimer({ storage: memoryStorage() });
  assert.equal(await lone.claim(key), true);
  // ayni depoyu goren ikinci sekme hemen susar (eski kural korunur)
  const shared = memoryStorage();
  assert.equal(await N.createAlertClaimer({ storage: shared }).claim(key), true);
  assert.equal(await N.createAlertClaimer({ storage: shared }).claim(key), false);
});

test('2. gecis D-2: yuk altinda kanal iletisi 200 ms gec gelse de varsayilan secim suresinde yalniz bir sekme calar', async () => {
  // WebKit'te agir yukte 120 ms'lik secim iki sekmeye de "caldim" dedirtti: aday iletisi pencere kapandiktan sonra geldi.
  assert.ok(N.CLAIM_ELECT_MS >= 300, `secim suresi ${N.CLAIM_ELECT_MS} ms`);
  assert.ok(N.CLAIM_ELECT_MS <= 600, 'uyari fark edilir gecikmeden calar');
  const hub = channelHub(200);
  const key = 's_1|p_1|bn_a';
  const tabs = ['t_b', 't_a'].map((tabId) => N.createAlertClaimer({ storage: memoryStorage(), channel: hub.channel(), tabId }));
  const r = await Promise.all(tabs.map((x) => x.claim(key)));
  assert.deepEqual(r, [false, true], `tam bir sekme calar: ${r}`);
});

test('ses ve titresim deseni: kisa (yarim saniyenin altinda), yumusak; ayni sekmede ust uste calmaz', () => {
  assert.ok(Array.isArray(N.TONE) && N.TONE.length >= 1);
  const end = Math.max(...N.TONE.map((n) => n.at + n.dur));
  assert.ok(end > 0.1 && end < 0.5, String(end));
  for (const n of N.TONE) {
    assert.ok(n.f >= 300 && n.f <= 2000, 'duyulur, tiz olmayan');
    assert.ok(n.peak > 0 && n.peak <= 0.3, 'yumusak');
  }
  assert.ok(N.VIBRATE_PATTERN.reduce((a, b) => a + b, 0) <= 400);
  assert.equal(N.toneAllowed(0, 10_000), true);
  assert.equal(N.toneAllowed(10_000, 10_000 + N.TONE_GAP_MS - 1), false);
  assert.equal(N.toneAllowed(10_000, 10_000 + N.TONE_GAP_MS), true);
});

test('yerel adres: localhost, 127.x, ::1 ve .localhost guvenli sayilir (tarayici kurali); yerel ag IP degil', () => {
  for (const h of ['localhost', '127.0.0.1', '127.1.2.3', '[::1]', '::1', 'app.localhost']) assert.equal(N.isLocalHost(h), true, h);
  for (const h of ['192.168.1.20', '10.0.0.5', 'ornek.trycloudflare.com', '']) assert.equal(N.isLocalHost(h), false, h);
});
