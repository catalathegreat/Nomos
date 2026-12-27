// SPEC-v14 6: haritayi yazdir (public/js/printmap.js, public/css/print.css). Kurgusal Model BM kriz haritasi oyunu;
// zararsiz arayuz kodu. Saf yardimcilar (gorunum secenekleri, kagit basligi, acik altlik esi, kisayol karari, donus
// plani, katman bekleme) ve hazirlik akisinin sirasi sahte harita ve sahte govdeyle dogrudan sinanir; kaynak
// sozlesmeleri (menu, CSS, base.css baski blogu) ayrica. Tarayicidaki hali raporda (uygulama-d1.md).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const local = memoryStorage();
local.setItem('nomos.lang', 'tr');
globalThis.localStorage = local;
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

const i18n = await import('../../shared/i18n.js');
const pm = await import('../../public/js/printmap.js');
const { legendEntries } = await import('../../public/js/legend.js');
const { BASEMAPS } = await import('../../public/js/map.js');

const session = { name: 'Lübnan Krizi', nameEn: 'Lebanon Crisis' };

test('printModes: delege ve gozlemci tek "own"; Kriz Masasi public (varsayilan) ve full; taraf gozunde viewas; sunumda yalniz public', () => {
  i18n.setLang('tr', { reload: false });
  const keys = (opts) => pm.printModes(opts).map((m) => m.key);
  assert.deepEqual(keys({ admin: false }), ['own']);
  assert.deepEqual(keys({ admin: true }), ['public', 'full']);
  assert.deepEqual(keys({ admin: true, viewAsId: 'p1', viewAsName: 'Taraf A' }), ['public', 'viewas', 'full']);
  assert.deepEqual(keys({ admin: true, presenting: true }), ['public']);
  const modes = pm.printModes({ admin: true, viewAsId: 'p1', viewAsName: 'Taraf A' });
  assert.match(modes[1].label, /Taraf A gözüyle/);
  assert.match(modes[0].label, /Herkese açık görünüm/);
  assert.match(modes[2].label, /gizli öğeler dahil/i);
});

test('printHeaderModel: dort modun metinleri tek dilde; full disinda uyari yok; tarih yoksa satir yok; adsiz oturum', () => {
  i18n.setLang('tr', { reload: false });
  const now = new Date(2026, 10, 15, 9, 5);
  const delegate = { role: 'delegate', username: 'ayse', displayName: 'Ayşe', displayNameEn: 'Ayse' };
  const own = pm.printHeaderModel({ session, me: delegate, mode: 'own', gameDate: '2027-01-15', conditions: 'Gece · Yağmurlu', now });
  assert.equal(own.title, 'Lübnan Krizi');
  assert.equal(own.dateLine, '15/01/2027 · Gece · Yağmurlu');
  assert.equal(own.printedAt, 'Yazdırıldı: 15/11/2026 09:05');
  assert.equal(own.viewerLine, 'Taraf: Ayşe');
  assert.equal(own.note, 'Bu çıktı yalnız sizin görebildiklerinizi gösterir.');
  assert.equal(own.warn, '');
  const obs = pm.printHeaderModel({ session, me: { role: 'observer', username: 'gz' }, mode: 'own', now });
  assert.equal(obs.viewerLine, 'Gözlemci: gz');
  assert.equal(obs.dateLine, '');
  const pub = pm.printHeaderModel({ session, me: { role: 'admin', username: 'km' }, mode: 'public', now });
  assert.equal(pub.viewerLine, 'Herkese açık görünüm');
  assert.equal(pub.warn, '');
  const va = pm.printHeaderModel({ session, me: { role: 'admin', username: 'km' }, mode: 'viewas', viewAsProfile: { username: 'b', displayName: 'Taraf B' }, now });
  assert.equal(va.viewerLine, 'Taraf B gözüyle');
  assert.equal(va.warn, '');
  const full = pm.printHeaderModel({ session, me: { role: 'admin', username: 'km' }, mode: 'full', now, hiddenLayers: 2 });
  assert.equal(full.viewerLine, 'Kriz Masası tam görünümü');
  assert.match(full.warn, /^GİZLİ ÖĞELER DAHİL\./);
  assert.match(full.note, /Kapattığınız katmanlar çıktıda yok\./);
  const untitled = pm.printHeaderModel({ session: { name: '' }, me: delegate, mode: 'own', now });
  assert.equal(untitled.title, '(adsız oturum)');
  // Ingilizce: Turkce metin karismaz
  i18n.setLang('en', { reload: false });
  const en = pm.printHeaderModel({ session, me: { role: 'admin', username: 'km' }, mode: 'full', now, gameDate: '2027-01-15' });
  assert.equal(en.title, 'Lebanon Crisis');
  assert.match(en.warn, /^INCLUDES HIDDEN ITEMS\./);
  assert.equal(en.printedAt, 'Printed: 15/11/2026 09:05');
  for (const v of Object.values(en)) assert.doesNotMatch(String(v), /[ğışçöüİ]|Yazdır|görünüm/);
  i18n.setLang('tr', { reload: false });
});

test('fmtPrintedAt: GG/AA/YYYY SS:dd', () => {
  assert.equal(pm.fmtPrintedAt(new Date(2026, 10, 15, 9, 5)), '15/11/2026 09:05');
  assert.equal(pm.fmtPrintedAt(new Date(2027, 0, 1, 23, 59)), '01/01/2027 23:59');
});

test('darkToLight: uc esleme; uydu ve acik altlik dokunulmaz; donen her anahtar BASEMAPS icinde ve acik', () => {
  assert.equal(pm.darkToLight('political-dark'), 'political-light');
  assert.equal(pm.darkToLight('carto-dark'), 'esri-light');
  assert.equal(pm.darkToLight('carto-dark-nolabels'), 'carto-light-nolabels');
  for (const k of ['esri-hybrid', 'esri-imagery-clean', 'political-light', 'osm', '', undefined, 'yok']) assert.equal(pm.darkToLight(k), null);
  for (const k of ['political-dark', 'carto-dark', 'carto-dark-nolabels']) {
    assert.ok(BASEMAPS[k], k);
    const light = pm.darkToLight(k);
    assert.ok(BASEMAPS[light] && BASEMAPS[light].light === true, light);
  }
});

test('legendEntries: adi bos satir atlanir, sira order alanina gore, swatch SVG dizesi; SPEC-v38 yalniz taraf satirlari', () => {
  i18n.setLang('tr', { reload: false });
  // delege gorunumu: ordu listesi yok, taraf satiri party: true tasir
  const view = { palette: [
    { id: 'c', order: 3, name: 'Üçüncü', fill: '#123456', public: true, party: true },
    { id: 'a', order: 1, name: 'Birinci', description: 'açıklama', fill: '#abcdef', public: true, party: true },
    { id: 'b', order: 2, name: '', fill: '#000000', public: true, party: true },
    { id: 'd', order: 0, name: 'Tarafsız etiket', fill: '#111111', public: true },
  ] };
  const rows = legendEntries(view);
  assert.deepEqual(rows.map((r) => r.id), ['a', 'c']);
  assert.equal(rows[0].desc, 'açıklama');
  assert.match(rows[0].swatch, /^<svg/);
  assert.deepEqual(legendEntries({}), []);
});

test('legendRows: tavan asilinca son satir "+n taraf daha" (SPEC-v38)', () => {
  i18n.setLang('tr', { reload: false });
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `e${i}`, name: `E${i}`, desc: '', swatch: '<svg></svg>' }));
  const r = pm.legendRows(many, 24);
  assert.equal(r.rows.length, 23);
  assert.equal(r.more, '+7 taraf daha');
  const few = pm.legendRows(many.slice(0, 5), 24);
  assert.equal(few.rows.length, 5);
  assert.equal(few.more, '');
});

test('printKeyAction: Ctrl+P ve Cmd+P metin kutusunda da yakalanir; giris ekraninda tarayiciya birakilir', () => {
  const k = (o) => pm.printKeyAction({ key: 'p', ctrl: true, inApp: true, ...o });
  assert.equal(k({}), 'open');
  assert.equal(k({ key: 'P' }), 'open');
  assert.equal(k({ ctrl: false, meta: true }), 'open');
  assert.equal(k({ inText: true }), 'open', 'metin kutusunda da (K-17)');
  assert.equal(k({ ctrl: false }), 'ignore');
  assert.equal(k({ alt: true }), 'ignore');
  assert.equal(k({ key: 'o' }), 'ignore');
  assert.equal(k({ inApp: false }), 'ignore');
  assert.equal(k({ busy: true }), 'swallow');
  assert.equal(k({ modalOpen: true }), 'modal');
});

test('modeTarget ve restoreTarget: public sunumu acar; full taraf gozunden cikar; donuste silinmis tarafa donulmez', () => {
  assert.deepEqual(pm.modeTarget('public', { presenting: false, viewAsId: 'p1' }), { presenting: true, viewAsId: null });
  assert.deepEqual(pm.modeTarget('viewas', { presenting: false, viewAsId: 'p1' }), { presenting: false, viewAsId: 'p1' });
  assert.deepEqual(pm.modeTarget('full', { presenting: false, viewAsId: 'p1' }), { presenting: false, viewAsId: null });
  assert.deepEqual(pm.modeTarget('own', { presenting: false, viewAsId: null }), { presenting: false, viewAsId: null });
  assert.deepEqual(pm.modeTarget('public', { presenting: true, viewAsId: null }), { presenting: true, viewAsId: null });
  const profiles = [{ id: 'p1' }];
  assert.deepEqual(pm.restoreTarget({ presenting: false, viewAsId: 'p1' }, profiles), { presenting: false, viewAsId: 'p1', lost: false });
  assert.deepEqual(pm.restoreTarget({ presenting: false, viewAsId: 'p2' }, profiles), { presenting: false, viewAsId: null, lost: true });
  assert.deepEqual(pm.restoreTarget({ presenting: true, viewAsId: null }, profiles), { presenting: true, viewAsId: null, lost: false });
});

function fakeLayer(loading) {
  const ls = {};
  return {
    isLoading: () => loading,
    once(ev, fn) { (ls[ev] ||= []).push(fn); return this; },
    off(ev, fn) { ls[ev] = (ls[ev] || []).filter((x) => x !== fn); return this; },
    fire(ev) { const list = ls[ev] || []; ls[ev] = []; list.forEach((f) => f()); },
    count: (ev) => (ls[ev] || []).length,
  };
}

test('waitForLayers: yalniz isLoading() === true olanlarin load olayi beklenir; ust sinir dolunca timedOut', async () => {
  const a = fakeLayer(true);
  const b = fakeLayer(null);
  const c = fakeLayer(false);
  const p = pm.waitForLayers([a, b, c, {}], 500);
  assert.equal(a.count('load'), 1);
  assert.equal(b.count('load'), 0);
  assert.equal(c.count('load'), 0);
  a.fire('load');
  assert.deepEqual(await p, { timedOut: false });
  const slow = fakeLayer(true);
  const r = await pm.waitForLayers([slow], 20);
  assert.deepEqual(r, { timedOut: true });
  assert.equal(slow.count('load'), 0, 'dinleyici birakilir');
  assert.deepEqual(await pm.waitForLayers([], 20), { timedOut: false });
});

// ---------------------------------------------------------------- hazirlik akisi (sahte ortam)
function fakeEnv({ presenting = false, viewAsId = null, tiny = false, profiles = [{ id: 'p1' }], base = 'political-dark', layers = [] } = {}) {
  const log = [];
  const cls = new Set();
  const store = {
    presenting, viewAsId, raw: { profiles },
    setPresenting(on) { log.push(`setPresenting(${on})|printing=${cls.has('zm-printing')}`); this.presenting = !!on; if (on) this.viewAsId = null; },
    setViewAs(id) { log.push(`setViewAs(${id})`); this.viewAsId = id || null; if (id) this.presenting = false; },
    select(sel) { log.push(`select(${sel})`); },
  };
  let center = { lat: 33, lng: 35 };
  let zoom = 6.5;
  const map = {
    getCenter: () => center, getZoom: () => zoom, getBounds: () => 'B0',
    invalidateSize(o) { log.push(`invalidateSize(${JSON.stringify(o)})|printing=${cls.has('zm-printing')}`); },
    setView(c, z) { log.push(`setView(${c.lat},${c.lng},${z})`); center = c; zoom = z; },
    fitBounds(b) { log.push(`fitBounds(${b})`); zoom = 5; },
    eachLayer(fn) { layers.forEach(fn); },
    move() { center = { lat: 0, lng: 0 }; zoom = 3; },
  };
  const env = {
    store, map, tiny,
    body: { classList: { add: (c) => { log.push(`add:${c}`); cls.add(c); }, remove: (c) => { log.push(`remove:${c}`); cls.delete(c); }, contains: (c) => cls.has(c) } },
    baseKey: () => base,
    setBase: (k) => { log.push(`setBase(${k})`); base = k; },
    mount: (mode) => log.push(`mount(${mode})|presenting=${store.presenting}`),
    unmount: () => log.push('unmount'),
    busy: (stage) => log.push(`busy(${stage})`),
    print: () => log.push('print'),
    frame: () => Promise.resolve(),
    toast: (m) => log.push(`toast(${m})`),
    focusBack: () => log.push('focusBack'),
    timeoutMs: 50,
  };
  return { env, log, cls, store, map };
}

test('akis: zm-printing setPresenting(true)dan once konur, donuste en son kalkar; masaustunde setView ile merkez korunur', async () => {
  const { env, log, cls, store } = fakeEnv({ viewAsId: 'p1' });
  const job = pm.createPrintJob(env, { mode: 'public', lightBase: true });
  await job.start();
  assert.ok(log.indexOf('add:zm-printing') < log.findIndex((x) => x.startsWith('setPresenting(true)')));
  assert.ok(log.includes('setPresenting(true)|printing=true'));
  assert.ok(log.includes('setBase(political-light)'));
  assert.ok(log.includes('mount(public)|presenting=true'), 'baslik ve lejant suzulmus gorunumle kurulur');
  assert.ok(log.some((x) => x.startsWith('invalidateSize({"pan":false})|printing=true')));
  assert.ok(log.includes('setView(33,35,6.5)'), 'masaustunde merkez ve yakinlastirma korunur');
  assert.ok(!log.some((x) => x.startsWith('fitBounds')));
  assert.equal(log.filter((x) => x === 'print').length, 1);
  assert.equal(job.state, 'printed');
  log.length = 0;
  job.restore();
  job.restore(); // ikinci cagri etkisiz
  assert.deepEqual(log.filter((x) => x.startsWith('setPresenting') || x.startsWith('setViewAs')), ['setPresenting(false)|printing=true', 'setViewAs(p1)']);
  assert.equal(log.filter((x) => x === 'remove:zm-printing').length, 1);
  const removeAt = log.indexOf('remove:zm-printing');
  assert.ok(removeAt > log.indexOf('setViewAs(p1)'));
  assert.ok(removeAt > log.indexOf('setBase(political-dark)'));
  assert.ok(removeAt > log.indexOf('unmount'));
  assert.ok(log.indexOf('setView(33,35,6.5)') > removeAt, 'eski goruntu sinif kalktiktan sonra geri kurulur');
  assert.equal(cls.has('zm-printing'), false);
  assert.equal(store.viewAsId, 'p1');
  assert.equal(job.state, 'done');
});

test('akis: hazirlik surerken iptal (Esc) window.print cagirmaz ve eski hale doner', async () => {
  const layer = fakeLayer(true);
  const { env, log, store } = fakeEnv({ layers: [layer] });
  env.timeoutMs = 2000;
  const job = pm.createPrintJob(env, { mode: 'public', lightBase: false });
  const p = job.start();
  await new Promise((r) => { setTimeout(r, 5); });
  assert.equal(job.state, 'preparing');
  job.cancel();
  layer.fire('load');
  await p;
  assert.ok(!log.includes('print'), 'window.print cagrilmadi');
  assert.ok(log.includes('remove:zm-printing'));
  assert.equal(store.presenting, false);
  assert.ok(!log.some((x) => x.startsWith('setBase')), 'acik altlik secilmediyse altliga dokunulmaz');
});

test('akis: sunum acikken yazdirma sunumu kapatmaz; donuste sunum acik kalir', async () => {
  const { env, log, store } = fakeEnv({ presenting: true });
  const job = pm.createPrintJob(env, { mode: 'public', lightBase: false });
  await job.start();
  job.restore();
  assert.ok(!log.some((x) => x.startsWith('setPresenting')));
  assert.equal(store.presenting, true);
});

test('akis: taraf gozundeyken public secildi, taraf bu arada silindi: taraf gozune donulmez, bilgi verilir', async () => {
  const { env, log, store } = fakeEnv({ viewAsId: 'p1' });
  const job = pm.createPrintJob(env, { mode: 'public', lightBase: false });
  await job.start();
  store.raw.profiles = [];
  job.restore();
  assert.ok(!log.some((x) => x.startsWith('setViewAs')));
  assert.equal(store.viewAsId, null);
  assert.ok(log.some((x) => x.startsWith('toast(')));
});

test('akis: dar ekranda fitBounds; ust sinir dolunca yine basilir ve uyari verilir', async () => {
  const { env, log } = fakeEnv({ tiny: true, layers: [fakeLayer(true)] });
  env.timeoutMs = 10;
  const job = pm.createPrintJob(env, { mode: 'own', lightBase: false });
  await job.start();
  assert.ok(log.includes('fitBounds(B0)'));
  assert.ok(log.includes('print'));
  assert.ok(log.some((x) => /toast\(.*döşeme/.test(x)));
  job.restore();
  assert.ok(log.includes('setView(33,35,6.5)'));
});

// ---------------------------------------------------------------- kaynak sozlesmeleri
test('kaynak: hesap menusunde herkes icin "Haritayı yazdır…" ve Kriz Masasi icin "Geri sayım…"', () => {
  // v19: renderUserMenu main-account.js'in son islevi; eski bitis isareti (sag panel izleme basligi) main-app.js'te kaldi
  const main = read('public/js/main-account.js');
  const menu = main.slice(main.indexOf('function renderUserMenu'));
  const printAt = menu.indexOf("t('Haritayı yazdır…', 'Print the map…')");
  assert.ok(printAt > 0);
  const line = menu.slice(menu.lastIndexOf('\n', menu.lastIndexOf('{', printAt)), printAt);
  assert.doesNotMatch(line, /admin|committee|author/, 'yazdirma satiri yetkiyle kosullanmaz');
  assert.match(menu, /icon: 'print'/);
  assert.match(menu, /import\('\.\/printmap\.js'\)\.then\(\(m\) => m\.openPrintDialog\(\)\)/);
  assert.match(menu, /committee && \{\s*\n\s*label: t\('Geri sayım…', 'Countdown…'\)/);
  assert.match(menu, /import\('\.\/sessionclock\.js'\)\.then\(\(m\) => m\.openTimerPanel && m\.openTimerPanel\(\)\)/);
});

test('kaynak: sunum onay metni QR dugmesini anar (SPEC-v14 9)', () => {
  const main = read('public/js/main-app.js');
  const fn = main.slice(main.indexOf('async function startPresenting'), main.indexOf('async function openWhoAmI'));
  assert.match(fn, /Paneller, araç çubuğu ve katılım kodu gizlenir; katılım adresinin QR kodunu başlıktaki QR düğmesiyle gösterebilirsiniz\./);
  assert.match(fn, /The panels, toolbar and join code are hidden; you can show the QR code of the join address with the QR button in the header\./);
  assert.match(fn, /Sunum kipi açılsın mı\?/);
  assert.match(fn, /Çıkmak için Esc tuşuna ya da sağ üstteki düğmeye basın\./);
});

test('kaynak: print.css belirtecler, yaprak, gizleme listesi; base.css baski blogu .leaflet-control-container gizlemez', () => {
  const css = read('public/css/print.css');
  assert.match(css, /--print-paper:/);
  assert.match(css, /--print-ink:/);
  assert.match(css, /--print-rule:/);
  assert.match(css, /@page\s*\{\s*size: A4 landscape;/);
  assert.match(css, /width: 277mm;/);
  assert.match(css, /height: 190mm;/);
  assert.match(css, /body\.zm-printing #map-wrap \{ --zm-ps: 1 !important; \}/);
  assert.match(css, /\.zm-noprint/);
  assert.match(css, /print-color-adjust: exact/);
  for (const sel of ['#toolbar', '.zm-gamedate', '.fx-banner', '.menu-pop', '.zm-cmenu', '.leaflet-zMeasure-pane', '.leaflet-control-zoom', '#toast-root']) {
    assert.ok(css.includes(sel), sel);
  }
  // sabit renk yalniz belirtec tanimlarinda (K-16)
  const body = css.replace(/:root[^{]*\{[^}]*\}/g, '');
  assert.doesNotMatch(body, /#[0-9a-fA-F]{3,8}\b/);
  const base = read('public/css/base.css');
  const block = base.slice(base.indexOf('@media print {'), base.indexOf('}', base.indexOf('@media print {')));
  assert.doesNotMatch(block, /leaflet-control-container/);
  assert.match(block, /#topbar/);
});

test('kaynak: printmap.js sunucuya yazmaz, her t( iki dilli; kisayol listesinde Ctrl+P', () => {
  const src = read('public/js/printmap.js');
  assert.doesNotMatch(src, /\bop\(|socket|fetch\(/);
  for (const m of src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `tek dilli t(): ${m[1]}`);
  // SPEC-v25 8.1: satirlar tek tabloda (shortcuts.js); tus adi modLabel ile yazilir
  assert.match(read('public/js/shortcuts.js'), /id: 'print', keys: \[\['Mod', 'P'\]\], group: 'general', level: 'all' \}, 'Haritayı yazdır', 'Print the map'\)/);
});

// ---------------------------------------------------------------- v14 inceleme duzeltmeleri (docs/denetim/paket1-2026-11-15/v14-duzeltme.md)

test('R4-4: iptal iki kare arasina duserse window.print cagrilmaz ve durum done kalir', async () => {
  const { env, log } = fakeEnv();
  const frames = [];
  env.frame = () => new Promise((r) => { frames.push(r); });
  const job = pm.createPrintJob(env, { mode: 'own', lightBase: false });
  const p = job.start();
  for (let i = 0; i < 20 && !frames.length; i++) await new Promise((r) => { setTimeout(r, 2); });
  assert.equal(frames.length, 1, 'ilk kare bekleniyor');
  frames[0]();
  for (let i = 0; i < 20 && frames.length < 2; i++) await new Promise((r) => { setTimeout(r, 2); });
  assert.equal(frames.length, 2, 'ikinci kare bekleniyor');
  job.cancel();
  frames[1]();
  await p;
  assert.ok(!log.includes('print'), 'window.print cagrilmadi');
  assert.equal(job.state, 'done');
  assert.equal(log.filter((x) => x === 'remove:zm-printing').length, 1);
});

test('R4-4: afterprint ve matchMedia donusu ayni anda gelse de restore bir kez isler', async () => {
  const { env, log } = fakeEnv();
  const job = pm.createPrintJob(env, { mode: 'own', lightBase: false });
  await job.start();
  assert.equal(job.state, 'printed');
  job.restore();
  job.restore();
  job.cancel();
  assert.equal(log.filter((x) => x === 'unmount').length, 1);
  assert.equal(log.filter((x) => x === 'focusBack').length, 1);
});

test('R4-9: donus adimlarindan biri firlatsa da zm-printing kalkar ve odak doner', async () => {
  const { env, log, cls } = fakeEnv();
  env.unmount = () => { throw new Error('sahte unmount hatasi'); };
  const job = pm.createPrintJob(env, { mode: 'own', lightBase: false });
  await job.start();
  assert.equal(cls.has('zm-printing'), true);
  const err = console.error;
  console.error = () => {};
  try { job.restore(); } finally { console.error = err; }
  assert.equal(cls.has('zm-printing'), false, 'sinif takili kalmadi');
  assert.ok(log.includes('focusBack'));
  assert.equal(job.state, 'done');
});

test('kapanis R4-4: afterprint yalniz baski asamasindaki isi geri alir; hazirlik surerken gelen afterprint isi bozmaz', () => {
  assert.equal(pm.restoresAfterPrint('printing'), true);
  assert.equal(pm.restoresAfterPrint('printed'), true);
  for (const st of ['idle', 'preparing', 'done', undefined, '']) assert.equal(pm.restoresAfterPrint(st), false, String(st));
  assert.match(read('public/js/printmap.js'), /if \(job && restoresAfterPrint\(job\.state\)\) setTimeout/);
});
