// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 6 (kol D): kendiliginden gecis (public/js/basemap-fallback.js).
// Zararsiz arayuz kodu. Denetleyici sahte katman (olay yayici), sahte saat ve sahte sessionStorage ile dogrudan
// sinanir: kesilen dosemede gecis, askida dosemede stall, Leaflet 'load' olayinin dinlenmemesi, gecisin kayitli
// tercihi yazmamasi (persist: false), bir kez bildirim, "Yeniden dene", ping-pong olmamasi, tema degisiminde cift.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); }, m };
}
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({}) });
globalThis.document = {
  documentElement: {},
  body: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, dataset: {} },
  addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {} }, setAttribute() {}, append() {} }),
};

const FB = await import('../../public/js/basemap-fallback.js');
const pm = await import('../../public/js/printmap.js');

const BASEMAPS = {
  'political-dark': { label: 'Siyasi (koyu)' },
  'political-light': { label: 'Siyasi (açık)', light: true },
  osm: { label: 'OSM', light: true },
  'esri-hybrid': { label: 'Uydu hibrit' },
  'offline-dark': { label: 'Çevrimdışı sade (koyu)', offline: true },
  'offline-light': { label: 'Çevrimdışı sade (açık)', light: true, offline: true },
};

function fakeLayer() {
  const handlers = new Map();
  const bound = [];
  return {
    bound,
    on(type, fn) { bound.push(type); if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(fn); return this; },
    off(type, fn) { const s = handlers.get(type); if (s) s.delete(fn); return this; },
    fire(type, e = {}) { for (const fn of [...(handlers.get(type) || [])]) fn({ type, tile: { dataset: {} }, ...e }); },
    count() { let n = 0; for (const s of handlers.values()) n += s.size; return n; },
  };
}

function rig({ storage = memoryStorage() } = {}) {
  let clock = 1000;
  const timers = [];
  const calls = { apply: [], notify: 0, again: 0 };
  let ctl;
  const env = {
    storage,
    calls,
    get now() { return clock; },
    advance(ms) {
      const until = clock + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const t = timers.find((x) => !x.done && x.at <= until);
        if (!t) break;
        clock = t.at;
        t.done = true;
        t.fn();
      }
      clock = until;
    },
    pending: () => timers.filter((t) => !t.done).length,
  };
  ctl = FB.createFallbackController({
    basemaps: BASEMAPS,
    apply: (key, opts) => { calls.apply.push([key, opts]); return Promise.resolve(true); },
    now: () => clock,
    setTimer: (fn, ms) => { const t = { fn, at: clock + ms, done: false }; timers.push(t); return t; },
    clearTimer: (t) => { if (t) t.done = true; },
    storage,
    notify: ({ onRetry }) => { calls.notify += 1; env.onRetry = onRetry; },
    notifyAgain: () => { calls.again += 1; },
  });
  env.ctl = ctl;
  return env;
}

test('offlineVariantFor ve isOfflineKey: acik altlik acik ese, digerleri (uydu dahil) koyuya', () => {
  assert.equal(FB.offlineVariantFor(BASEMAPS['political-light']), 'offline-light');
  assert.equal(FB.offlineVariantFor(BASEMAPS.osm), 'offline-light');
  assert.equal(FB.offlineVariantFor(BASEMAPS['political-dark']), 'offline-dark');
  assert.equal(FB.offlineVariantFor(BASEMAPS['esri-hybrid']), 'offline-dark');
  assert.equal(FB.offlineVariantFor(undefined), 'offline-dark');
  assert.deepEqual(['offline-dark', 'offline-light', 'osm', '', null].map(FB.isOfflineKey), [true, true, false, false, false]);
  assert.equal(FB.NOTED_KEY, 'nomos.bmFallbackNoted');
});

test('kesilen dosemeler: altinci hatada tek gecis, persist yok, bildirim bir kez, tercih edilen altlik hatirlanir', () => {
  const env = rig();
  const a = fakeLayer(); const b = fakeLayer();
  assert.equal(env.ctl.resolve('political-dark', 'user'), 'political-dark');
  env.ctl.watch([a, b], 'political-dark');
  for (let i = 0; i < 20; i++) (i % 2 ? b : a).fire('tileloadstart');
  for (let i = 0; i < 5; i++) a.fire('tileerror');
  assert.equal(env.calls.apply.length, 0, 'bes hata gecirmez');
  b.fire('tileerror');
  assert.deepEqual(env.calls.apply, [['offline-dark', { persist: false, quiet: true, reason: 'fallback' }]]);
  assert.equal(env.ctl.isActive(), true);
  assert.equal(env.ctl.intended(), 'political-dark');
  assert.equal(env.calls.notify, 1);
  assert.equal(a.count() + b.count(), 0, 'eski katmanlardan dinleyiciler sokuldu');
  // gec gelen olaylar (eski katman) bir sey yapmaz; zaman gecse de kendiliginden geri donus yok
  for (let i = 0; i < 10; i++) a.fire('tileerror');
  env.advance(60000);
  assert.equal(env.calls.apply.length, 1, 'ping-pong yok, geri donus yok');
  assert.deepEqual(JSON.parse(env.storage.getItem('nomos.bmFallbackNoted')), ['political-dark']);
});

test("askida dosemeler: hata da 'load' da gelse 8 sn sonra stall; denetleyici 'load' dinlemez (U-18)", () => {
  const env = rig();
  const a = fakeLayer();
  env.ctl.resolve('political-light', 'user');
  env.ctl.watch([a], 'political-light');
  for (let i = 0; i < 35; i++) a.fire('tileloadstart');
  a.fire('load'); // Leaflet butun dosemeler hatali da olsa atar: basari degil
  assert.equal(a.bound.includes('load'), false, "'load' dinlenmiyor");
  assert.deepEqual([...new Set(a.bound)].sort(), ['tileabort', 'tileerror', 'tileload', 'tileloadstart']);
  env.advance(7999);
  assert.equal(env.calls.apply.length, 0, '8 sn dolmadan gecis yok');
  env.advance(1);
  assert.deepEqual(env.calls.apply, [['offline-light', { persist: false, quiet: true, reason: 'fallback' }]]);
  assert.equal(env.pending(), 0, 'zamanlayici kalmadi');
});

test('serbest dosemeler: gecis yok; Esri gri dosemesi (zmEmpty) ag kaniti, hata degil', () => {
  const env = rig();
  const a = fakeLayer();
  env.ctl.resolve('political-dark', 'user');
  env.ctl.watch([a], 'political-dark');
  for (let i = 0; i < 40; i++) a.fire('tileloadstart');
  for (let i = 0; i < 30; i++) a.fire('tileload');
  for (let i = 0; i < 10; i++) a.fire('tileload', { tile: { dataset: { zmEmpty: '1' } } });
  a.fire('tileerror'); a.fire('tileerror');
  env.advance(30000);
  assert.equal(env.calls.apply.length, 0);
  assert.equal(env.ctl.isActive(), false);
  // tek tuk hata (30'da 3) da gecirmez
  for (let i = 0; i < 30; i++) { a.fire('tileloadstart'); a.fire(i % 10 === 9 ? 'tileerror' : 'tileload'); }
  assert.equal(env.calls.apply.length, 0);
});

test('cevrimdisi altlik izlenmez: dinleyici kurulmaz, zamanlayici yok', () => {
  const env = rig();
  const a = fakeLayer();
  assert.equal(env.ctl.resolve('offline-dark', 'user'), 'offline-dark');
  env.ctl.watch([a], 'offline-dark');
  assert.equal(a.count(), 0);
  assert.equal(env.pending(), 0);
});

test('Yeniden dene: tercih edilen altlik persist olmadan denenir; yine dusunce yine gecis, ikinci bildirim yok, tek satir', () => {
  const env = rig();
  let a = fakeLayer();
  env.ctl.resolve('political-dark', 'user');
  env.ctl.watch([a], 'political-dark');
  for (let i = 0; i < 6; i++) { a.fire('tileloadstart'); a.fire('tileerror'); }
  assert.equal(env.calls.apply.length, 1);
  env.ctl.watch([fakeLayer()], env.ctl.resolve('offline-dark', 'fallback'));
  // kullanici bildirimdeki dugmeye basar
  env.onRetry();
  assert.deepEqual(env.calls.apply[1], ['political-dark', { persist: false, quiet: true, reason: 'retry' }]);
  assert.equal(env.ctl.resolve('political-dark', 'retry'), 'political-dark');
  assert.equal(env.ctl.isActive(), false);
  a = fakeLayer();
  env.ctl.watch([a], 'political-dark');
  for (let i = 0; i < 6; i++) { a.fire('tileloadstart'); a.fire('tileerror'); }
  assert.deepEqual(env.calls.apply[2], ['offline-dark', { persist: false, quiet: true, reason: 'fallback' }]);
  assert.equal(env.calls.notify, 1, 'ikinci bildirim yok');
  assert.equal(env.calls.again, 1, 'yeniden denemenin sonucu tek satir');
  assert.equal(env.calls.apply.length, 3, 'deneme basina bir gecis');
  // ctl.retry de ayni yolu kullanir
  env.ctl.retry();
  assert.deepEqual(env.calls.apply[3], ['political-dark', { persist: false, quiet: true, reason: 'retry' }]);
});

test('bildirim sekme basina bir kez: yenilemede (ayni sessionStorage) yine dusulurse bildirim cikmaz', () => {
  const storage = memoryStorage();
  const first = rig({ storage });
  const a = fakeLayer();
  first.ctl.resolve('political-dark', 'auto');
  first.ctl.watch([a], 'political-dark');
  for (let i = 0; i < 6; i++) { a.fire('tileloadstart'); a.fire('tileerror'); }
  assert.equal(first.calls.notify, 1);
  const reload = rig({ storage });
  const b = fakeLayer();
  reload.ctl.resolve('political-dark', 'auto');
  reload.ctl.watch([b], 'political-dark');
  for (let i = 0; i < 6; i++) { b.fire('tileloadstart'); b.fire('tileerror'); }
  assert.equal(reload.calls.apply.length, 1, 'yine gecer');
  assert.equal(reload.calls.notify, 0, 'yine bildirmez');
  // sessionStorage erisilemezse bildirim yine bir kez (hata atmaz)
  const broken = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
  const c = rig({ storage: broken });
  const l = fakeLayer();
  c.ctl.resolve('osm', 'user');
  c.ctl.watch([l], 'osm');
  for (let i = 0; i < 6; i++) { l.fire('tileloadstart'); l.fire('tileerror'); }
  assert.equal(c.calls.notify, 1);
  assert.equal(c.calls.apply[0][0], 'offline-light');
});

test('gecici durumda programli istek (tema, oturum, yazdirma donusu) yalniz cevrimdisi cifti secer; kullanici secimi bitirir', () => {
  const env = rig();
  const a = fakeLayer();
  env.ctl.resolve('political-dark', 'auto');
  env.ctl.watch([a], 'political-dark');
  for (let i = 0; i < 6; i++) { a.fire('tileloadstart'); a.fire('tileerror'); }
  assert.equal(env.ctl.resolve('offline-dark', 'fallback'), 'offline-dark');
  // tema acik oldu
  assert.equal(env.ctl.resolve('political-light', 'auto'), 'offline-light');
  assert.equal(env.ctl.intended(), 'political-light');
  assert.equal(env.ctl.isActive(), true);
  // yazdirma acik altliga cevirir, sonra geri doner: intended bozulmaz
  assert.equal(env.ctl.resolve('offline-light', 'auto'), 'offline-light');
  assert.equal(env.ctl.resolve('offline-dark', 'auto'), 'offline-dark');
  assert.equal(env.ctl.intended(), 'political-light');
  // uydu koyuya
  assert.equal(env.ctl.resolve('esri-hybrid', 'auto'), 'offline-dark');
  // kullanici secicide baska altlik secer: yeni bilincli secim, gecici durum biter
  assert.equal(env.ctl.resolve('osm', 'user'), 'osm');
  assert.equal(env.ctl.isActive(), false);
  assert.equal(env.ctl.intended(), null);
  const b = fakeLayer();
  env.ctl.watch([b], 'osm');
  assert.ok(b.count() > 0, 'saglik izleme yeniden basladi');
});

test('watch her cagrida eski izleyiciyi soker ve sagligi sifirlar', () => {
  const env = rig();
  const a = fakeLayer();
  env.ctl.resolve('political-dark', 'user');
  env.ctl.watch([a], 'political-dark');
  for (let i = 0; i < 5; i++) { a.fire('tileloadstart'); a.fire('tileerror'); }
  const b = fakeLayer();
  env.ctl.resolve('osm', 'user');
  env.ctl.watch([b], 'osm');
  assert.equal(a.count(), 0);
  b.fire('tileloadstart'); b.fire('tileerror');
  assert.equal(env.calls.apply.length, 0, 'onceki altligin bes hatasi yeni altliga tasinmadi');
  for (let i = 0; i < 3; i++) a.fire('tileloadstart');
  env.advance(20000);
  assert.equal(env.calls.apply.length, 0, 'eski katmanin askidaki istegi stall saymaz');
  env.ctl.stop();
  assert.equal(b.count(), 0);
});

test('sessionDefaultState: gecici durumda "Oturum varsayılanı yap" pasif ve nedeni iki dilde', () => {
  const off = FB.sessionDefaultState(false);
  assert.deepEqual(off, { disabled: false, hint: '' });
  const on = FB.sessionDefaultState(true);
  assert.equal(on.disabled, true);
  assert.match(on.hint, /geçici olarak çevrimdışı/);
  assert.match(on.hint, /önce yeniden deneyin/);
});

test('printmap darkToLight: koyu cevrimdisi acik ese; acik olan dokunulmaz', () => {
  assert.ok(pm, 'printmap yuklendi');
  assert.equal(pm.darkToLight('offline-dark'), 'offline-light');
  assert.equal(pm.darkToLight('offline-light'), null);
});
