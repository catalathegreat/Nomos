// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 bolum 2: Paket 3B iskeleti. Zararsiz arayuz ve sunucu kodu.
// YALNIZ baglanti sinanir (SPEC-v17 2.3): kayit islevleri disa acik ve routes.js her birini bir kez cagiriyor,
// exportSlot yuvasi, loadRoundData'nin uc donus bicimi (rawKeys, .bak, maxBytes), shared/rounds.js'in eski kopyalarla
// ayni karari, PUBLIC_VIEWER'in tek nesne olmasi, kayit noktalarinin hata atan saglayiciyi yok saymasi, Gecmis kilidi,
// MODULES satirlari ve index.html baglantilari. "Kol henuz yok" hali (bos donus, satir yoklugu, false) hicbir yerde
// iddia edilmez; kollar bu dosyayi degistirmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const exists = (rel) => fs.existsSync(new URL(rel, ROOT));
const count = (text, needle) => text.split(needle).length - 1;

// store.js yuklenirken window'a yazar; tarayici yerine en kucuk ortam
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = globalThis.localStorage || memStore();
globalThis.sessionStorage = globalThis.sessionStorage || memStore();
globalThis.window = globalThis;

const { exportSlot, createExportState } = await import('../../server/route-deps.js');
const { loadRoundData } = await import('../../server/round-data.js');
const { createRoundStore, roundHeader, AUTO_ROUND_RE: SERVER_AUTO_RE } = await import('../../server/snapshots.js');
const sharedRounds = await import('../../shared/rounds.js');
const clientRounds = await import('../../public/js/rounds.js');

// ---------------------------------------------------------------- sunucu: kayit islevleri ve deps

test('sunucu modulleri kayit islevlerini disa verir; routes.js her birini bir kez cagirir', async () => {
  const tpl = await import('../../server/template.js');
  const rr = await import('../../server/round-read.js');
  const ch = await import('../../server/chronicle.js');
  assert.equal(typeof tpl.registerTemplateRoutes, 'function');
  assert.equal(typeof tpl.templateImport, 'function');
  assert.equal(typeof rr.registerRoundReadRoutes, 'function');
  assert.equal(typeof ch.registerChronicleRoutes, 'function');
  const routes = read('server/routes.js');
  assert.equal(count(routes, 'registerTemplateRoutes(router, deps)'), 1);
  assert.equal(count(routes, 'registerRoundReadRoutes(router, deps)'), 1);
  assert.equal(count(routes, 'registerChronicleRoutes(router, deps)'), 1);
  assert.equal(count(routes, 'await templateImport(req, res, deps)'), 1);
  // kayitlar 404 isleyicisinden once, ice aktarma kancasi ice aktarma isleyicisinin icinde
  const notFound = routes.indexOf("error: 'Böyle bir uç yok'");
  for (const fn of ['registerTemplateRoutes', 'registerRoundReadRoutes', 'registerChronicleRoutes']) {
    assert.ok(routes.indexOf(`${fn}(router, deps)`) < notFound, `${fn} 404'ten once`);
  }
  const imp = routes.indexOf("router.post('/sessions/import', h(async");
  assert.ok(imp > 0 && routes.indexOf('await templateImport(req, res, deps)') > imp);
  assert.ok(routes.indexOf('await templateImport(req, res, deps)') < routes.indexOf('sessionFromProject(b.project', imp));
  // dogrulama: kancanin donusu okunur (true: yaniti A yazdi, bugunku ice aktarma kosmaz)
  assert.match(routes, /const viaTemplate = await templateImport\(req, res, deps\);\s*if \(viaTemplate\) return;/);
});

test('dogrulama: deps.exportSlot /export ile ayni yuvayi kullanir', () => {
  const routes = read('server/routes.js');
  const block = routes.slice(routes.indexOf('const deps = {'), routes.indexOf('};', routes.indexOf('const deps = {')));
  assert.match(block, /exportSlot: \(sid, opts = \{\}\) => takeExportSlot\(sid, opts && opts\.what\)/);
  assert.equal(count(routes, 'createExportState()'), 1, 'tek yuva durumu');
  assert.match(routes, /const takeExportSlot = \(sid, what\) => exportSlot\(exportState, sid, \{ parallel: lim\.exportParallel, HttpError, what \}\);/);
});

test('deps nesnesi: SPEC-v17 2.1 alanlari; yeni moduller routes.js icermez (U-10, U-11)', () => {
  const routes = read('server/routes.js');
  const start = routes.indexOf('const deps = {');
  assert.ok(start > 0);
  const block = routes.slice(start, routes.indexOf('};', start));
  for (const k of ['db', 'tokenOf', 'lim', 'HttpError', 'exportSlot', 'loadRound', 'authResponse', 'guardSessionCap', 'issueToken', 'ipOf']) {
    assert.match(block, new RegExp(`\\b${k}\\b`), k);
  }
  assert.match(block, /loadRound: \(session, roundId, opts\) => loadRoundData\(db, session, roundId, opts\)/);
  for (const rel of ['server/route-deps.js', 'server/round-data.js', 'server/template.js', 'server/round-read.js', 'server/chronicle.js']) {
    const src = read(rel);
    assert.doesNotMatch(src, /from ['"]\.\/routes\.js['"]/, `${rel} routes.js'i ice aktarmaz`);
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
  }
});

test('battleTitle disa acik; index.js sinir aciklamasinda yeni sinir adlari', async () => {
  const b = await import('../../server/bulletins.js');
  assert.equal(typeof b.battleTitle, 'function');
  const idx = read('server/index.js');
  const line = idx.split('\n').find((l) => l.includes('limits, // REST sinirlari'));
  assert.ok(line);
  for (const k of ['roundReadBytes', 'roundReadParallel', 'roundReadPerMin', 'chronicleParallel', 'chroniclePerHour',
    'chronicleMaxMs', 'chronicleImageBytes', 'chronicleMediaBytes']) assert.ok(line.includes(k), k);
});

// ---------------------------------------------------------------- exportSlot

class TestHttpError extends Error {
  constructor(status, message, messageEn, headers) { super(message); this.status = status; this.messageEn = messageEn; this.headers = headers; }
}
const SAME = 'Bu komitenin proje dosyası şu anda hazırlanıyor. İndirme bitince yeniden deneyin.';
const BUSY = 'Sunucu başka proje dosyaları hazırlıyor. Biraz sonra yeniden deneyin.';

test('exportSlot: ayni oturumda ikinci alma 503; release sonrasi yeniden; genel sinir ikinci metni verir', () => {
  const st = createExportState();
  const opts = { parallel: 2, HttpError: TestHttpError };
  const r1 = exportSlot(st, 's_aaaaaa1', opts);
  assert.equal(typeof r1, 'function');
  assert.throws(() => exportSlot(st, 's_aaaaaa1', opts), (e) => e instanceof TestHttpError && e.status === 503
    && e.message === SAME && e.messageEn === "This committee's project file is being prepared right now. Try again when the download finishes."
    && e.headers['Retry-After'] === '10');
  r1();
  r1(); // ikinci release zararsiz: sayac eksiye dusmez
  assert.equal(st.running, 0);
  const r2 = exportSlot(st, 's_aaaaaa1', opts);
  const r3 = exportSlot(st, 's_bbbbbb2', opts);
  assert.throws(() => exportSlot(st, 's_cccccc3', opts), (e) => e.status === 503 && e.message === BUSY
    && e.messageEn === 'The server is preparing other project files. Try again shortly.');
  r2();
  const r4 = exportSlot(st, 's_cccccc3', opts);
  r3(); r4();
  assert.deepEqual([st.running, st.sessions.size], [0, 0]);
  // HttpError verilmezse de ayni alanlari tasiyan hata
  const r5 = exportSlot(st, 's_dddddd4');
  assert.throws(() => exportSlot(st, 's_dddddd4'), (e) => e.status === 503 && e.message === SAME);
  r5();
});

test('exportSlot what (v17 R1-3): sablon kendi iki 503 metnini alir; varsayilan ve bilinmeyen deger /export metni', () => {
  const st = createExportState();
  const opts = { parallel: 1, HttpError: TestHttpError };
  const r1 = exportSlot(st, 's_aaaaaa1', opts);
  assert.throws(() => exportSlot(st, 's_aaaaaa1', { ...opts, what: 'template' }), (e) => e.status === 503
    && e.message === 'Bu komiteden bir dosya şu anda hazırlanıyor; bitince yeniden deneyin.'
    && e.messageEn === 'A file from this committee is being prepared right now; try again when it finishes.'
    && e.headers['Retry-After'] === '10');
  assert.throws(() => exportSlot(st, 's_bbbbbb2', { ...opts, what: 'template' }), (e) => e.status === 503
    && e.message === 'Sunucu başka dosyalar hazırlıyor; biraz sonra yeniden deneyin.'
    && e.messageEn === 'The server is preparing other files; try again shortly.');
  assert.throws(() => exportSlot(st, 's_aaaaaa1', { ...opts, what: 'project' }), (e) => e.message === SAME);
  assert.throws(() => exportSlot(st, 's_aaaaaa1', { ...opts, what: 'yok' }), (e) => e.message === SAME, 'bilinmeyen deger varsayilana duser');
  assert.throws(() => exportSlot(st, 's_bbbbbb2', opts), (e) => e.message === BUSY);
  r1();
  assert.deepEqual([st.running, st.sessions.size], [0, 0], 'dolu yuvada atilan hata sayaci bozmaz');
  assert.match(read('server/template.js'), /deps\.exportSlot\(s\.id, \{ what: 'template' \}\)/);
});

test('/export rotasi exportSlot yuvasini kullanir (metinler tek yerde)', () => {
  const routes = read('server/routes.js');
  const at = routes.indexOf("router.get('/sessions/:id/export'");
  const body = routes.slice(at, routes.indexOf('}));', at));
  assert.match(body, /takeExportSlot\(found\.session\.id\)/);
  assert.match(body, /release\(\)/);
  assert.equal(count(routes, SAME), 0, 'metin routes.js icinde kopya olarak durmaz');
  assert.equal(count(read('server/route-deps.js'), SAME), 1);
});

// ---------------------------------------------------------------- loadRoundData

const SID = 's_v17isk01';
const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17isk-'));

async function fixture() {
  const dir = tmpDir();
  const snapshots = createRoundStore(dir);
  const reads = [];
  const db = { snapshots: { ...snapshots, read: (sid, id) => { reads.push(id); return snapshots.read(sid, id); } } };
  const fileRound = {
    id: 'n_dosya001', name: 'Tur 1 sonu', nameEn: 'End of round 1', createdAt: 1000, by: 'p_admin',
    data: { layers: [{ id: 'l_a', name: 'A', order: 0, visibility: { mode: 'public' } }], items: [] },
  };
  const { bytes } = await snapshots.write(SID, fileRound);
  const bakRound = { id: 'n_yedek001', name: 'Tur 2 sonu', nameEn: '', createdAt: 2000, by: '', data: { layers: [], items: [], gameDate: '2030-01-02' } };
  const bak = await snapshots.write(SID, bakRound);
  const file = snapshots.fileOf(SID, bakRound.id);
  fs.renameSync(file, `${file}.bak`);
  const session = {
    id: SID,
    snapshots: [
      roundHeader(fileRound, bytes),
      roundHeader(bakRound, bak.bytes),
      // eski bicim: icerik baslikta
      { id: 'n_eski0001', name: 'Eski', nameEn: '', createdAt: 500, by: '', data: { layers: [], items: [], palette: [] } },
      // dosyasi olmayan baslik
      { id: 'n_yok00001', name: 'Yok', nameEn: '', createdAt: 600, by: '', itemCount: 0, bytes: 10 },
      // basligi buyuk: dosya acilmadan reddedilir
      { id: 'n_buyuk001', name: 'Büyük', nameEn: '', createdAt: 700, by: '', itemCount: 0, bytes: 5000 },
    ],
  };
  return { dir, db, reads, session, fileRound };
}

test('loadRoundData: dosyadaki tur { head, data, rawKeys }; ham nesne temizlikten etkilenmez', async () => {
  const { dir, db, session, fileRound } = await fixture();
  try {
    const got = await loadRoundData(db, session, 'n_dosya001');
    assert.equal(got.head, session.snapshots[0], 'head oturumdaki baslik');
    assert.deepEqual(got.data, fileRound.data);
    assert.deepEqual([...got.rawKeys].sort(), ['items', 'layers']);
    const clean = await loadRoundData(db, session, 'n_dosya001', { sanitize: true });
    assert.deepEqual([...clean.rawKeys].sort(), ['items', 'layers'], 'rawKeys temizlikten once okunur');
    assert.ok(Array.isArray(clean.data.palette) && Array.isArray(clean.data.factions), 'geri yukleme temizligi eksik listeleri doldurur');
    assert.equal(clean.data.layers.length, 1);
    // deps.loadRound ile ayni islev: eski bicim (icerik baslikta)
    const old = await loadRoundData(db, session, 'n_eski0001', { sanitize: true });
    assert.deepEqual([...old.rawKeys].sort(), ['items', 'layers', 'palette']);
    assert.deepEqual(session.snapshots[2].data, { layers: [], items: [], palette: [] }, 'baslikteki ham veri degismez');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('loadRoundData: .bak geri donusu, missing ve maxBytes (dosya acilmadan)', async () => {
  const { dir, db, reads, session } = await fixture();
  const warn = console.warn;
  console.warn = () => {};
  try {
    const bak = await loadRoundData(db, session, 'n_yedek001');
    assert.equal(bak.data.gameDate, '2030-01-02', 'ana dosya yokken .bak okunur');
    assert.deepEqual(await loadRoundData(db, session, 'n_yok00001'), { missing: true });
    assert.deepEqual(await loadRoundData(db, session, 'n_bilinmez1'), { missing: true });
    assert.deepEqual(await loadRoundData(db, session, 42), { missing: true });
    assert.deepEqual(await loadRoundData(db, null, 'n_dosya001'), { missing: true });
    reads.length = 0;
    assert.deepEqual(await loadRoundData(db, session, 'n_buyuk001', { maxBytes: 4999 }), { tooLarge: true, bytes: 5000 });
    assert.equal(reads.length, 0, 'boyut basliktan: dosya okunmaz');
    const fileBytes = session.snapshots[0].bytes;
    assert.ok(fileBytes > 0);
    assert.deepEqual(await loadRoundData(db, session, 'n_dosya001', { maxBytes: fileBytes - 1 }), { tooLarge: true, bytes: fileBytes });
    assert.equal(reads.length, 0);
    const ok = await loadRoundData(db, session, 'n_dosya001', { maxBytes: fileBytes });
    assert.ok(ok.data && reads.length === 1, 'sinira esit tur okunur');
    // eski bicimde baslikta bytes yok: icerigin JSON boyu sayilir
    const oldBytes = Buffer.byteLength(JSON.stringify(session.snapshots[2].data));
    assert.deepEqual(await loadRoundData(db, session, 'n_eski0001', { maxBytes: oldBytes - 1 }), { tooLarge: true, bytes: oldBytes });
    // db.snapshots yoksa dosya kipindeki tur bulunamaz
    assert.deepEqual(await loadRoundData({}, session, 'n_dosya001'), { missing: true });
  } finally {
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('dogrulama: sanitize ham tur nesnesine dokunmaz (dosya ve eski bicim)', async () => {
  const { dir, db, session } = await fixture();
  try {
    const rich = {
      layers: [{ id: 'l_a', name: 'A', order: 0, visibility: { mode: 'custom', allowedProfiles: ['p_x'] } }],
      items: [{ id: 'i_aaaaaa1', type: 'marker', layerId: 'l_a', title: '  Boşluklu  ', geometry: { type: 'Point', coordinates: [30, 40] } }],
      countries: { TR: { color: '#123456' } },
    };
    session.snapshots[2].data = rich;
    const before = JSON.stringify(rich);
    const got = await loadRoundData(db, session, 'n_eski0001', { sanitize: true });
    assert.notEqual(got.data, rich, 'temizlik kopyaya uygulanir');
    assert.equal(JSON.stringify(rich), before, 'baslikteki ham veri degismez');
    const plain = await loadRoundData(db, session, 'n_eski0001');
    assert.equal(plain.data, rich, 'sanitize false: ham nesnenin kendisi');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- shared/rounds.js

test('shared/rounds.js eski kopyalarla ayni karari verir', () => {
  const logSrc = read('public/js/panels/log.js');
  const m = /const AUTO_SNAPSHOT_RE = (\/.+\/i);/.exec(logSrc);
  assert.ok(m);
  for (const re of [SERVER_AUTO_RE, clientRounds.AUTO_ROUND_RE]) {
    assert.equal(sharedRounds.AUTO_ROUND_RE.source, re.source);
    assert.equal(sharedRounds.AUTO_ROUND_RE.flags, re.flags);
  }
  assert.equal(`/${sharedRounds.AUTO_ROUND_RE.source}/${sharedRounds.AUTO_ROUND_RE.flags}`, m[1]);
  const list = [
    { id: 'n_1', name: 'Tur 1 sonu', nameEn: 'End of round 1' },
    { id: 'n_2', name: 'Geri yükleme öncesi (16.11)', nameEn: '' },
    { id: 'n_3', name: '', nameEn: 'Before restore (16/11)' },
    { id: 'n_4', name: 'X', auto: true },
    { id: 'n_5', name: 'geri yükleme öncesi küçük harf' },
    { id: 'n_6', name: 'Tur: Geri yükleme öncesi değil' },
    { name: 'kimliksiz' },
    null, 'metin', [],
  ];
  for (const x of list) {
    assert.equal(sharedRounds.isAutoRound(x), clientRounds.isAutoRound(x), JSON.stringify(x));
    if (x && typeof x === 'object' && !Array.isArray(x)) {
      assert.equal(sharedRounds.isAutoRound(x), roundHeader(x).auto === true, `sunucu ${JSON.stringify(x)}`);
    }
  }
  assert.deepEqual(sharedRounds.manualRounds(list), clientRounds.manualRounds(list));
  assert.deepEqual(sharedRounds.manualRounds(list).map((x) => x.id), ['n_1', 'n_6']);
  assert.deepEqual(sharedRounds.manualRounds(null), []);
});

// ---------------------------------------------------------------- PUBLIC_VIEWER

test('PUBLIC_VIEWER: shared ve store.js yolundan ayni nesne', async () => {
  const { PUBLIC_VIEWER: shared } = await import('../../shared/public-viewer.js');
  const { PUBLIC_VIEWER: client } = await import('../../public/js/store.js');
  assert.equal(client, shared);
  assert.ok(Object.isFrozen(shared));
  assert.equal(shared.role, 'observer');
  // dogrulama: B store.js'e dokunur; ice aktarma satirinda baska ad da olabilir, yalniz kaynak sinanir
  assert.match(read('public/js/store.js'), /import \{[^}]*\bPUBLIC_VIEWER\b[^}]*\} from '\/shared\/public-viewer\.js';/);
});

// ---------------------------------------------------------------- istemci kayit noktalari

test('registerAccountMenuRows: hata atan ve dizi donmeyen saglayici yok sayilir, oteki calisir', async () => {
  const { registerAccountMenuRows, accountMenuRows } = await import('../../public/js/account-menu.js');
  const err = console.error;
  console.error = () => {};
  try {
    const rowFile = { label: 'Dosya satırı' };
    const rowCommittee = { label: 'Komite satırı' };
    const notArray = { label: 'dizi değil' };
    let seen = null;
    registerAccountMenuRows('file', () => { throw new Error('bozuk'); });
    registerAccountMenuRows('file', () => notArray);
    registerAccountMenuRows('file', (info) => { seen = info; return [rowFile]; });
    registerAccountMenuRows('committee', () => [rowCommittee]);
    const info = { admin: true, viewing: false, presenting: false, connected: true };
    const file = accountMenuRows('file', info);
    assert.ok(file.includes(rowFile));
    assert.ok(!file.includes(notArray));
    assert.equal(seen, info, 'info oldugu gibi iletilir');
    assert.ok(!file.includes(rowCommittee), 'gruplar ayri');
    assert.ok(accountMenuRows('committee', info).includes(rowCommittee));
  } finally {
    console.error = err;
  }
});

test('round-actions: hata atan saglayici yok sayilir; dugum ve dugum dizisi alinir; kilit ac/kapa dinleyiciyi cagirir', async () => {
  const RA = await import('../../public/js/round-actions.js');
  const err = console.error;
  console.error = () => {};
  try {
    const head = { nodeType: 1, id: 'baslik' };
    const rowNode = { nodeType: 1, id: 'satir' };
    let ticks = 0;
    const off = RA.onRoundActionsChange(() => { ticks++; });
    RA.registerRoundsHeaderAction(() => { throw new Error('bozuk'); });
    RA.registerRoundsHeaderAction(() => 'metin');
    RA.registerRoundsHeaderAction(() => head);
    assert.ok(ticks >= 3, 'kayit paneli yeniden cizdirir');
    assert.ok(RA.roundsHeaderActions().includes(head));
    assert.ok(!RA.roundsHeaderActions().includes('metin'));
    let gotRound = null;
    RA.registerRoundRowAction(() => { throw new Error('bozuk'); });
    RA.registerRoundRowAction((round) => { gotRound = round; return [rowNode, null]; });
    const round = { id: 'n_1' };
    const rows = RA.roundRowActions(round);
    assert.ok(rows.includes(rowNode));
    assert.ok(!rows.includes(null));
    assert.equal(gotRound, round);
    RA.setRoundWriteLock(true);
    assert.equal(RA.isRoundWriteLocked(), true);
    const before = ticks;
    RA.setRoundWriteLock(true);
    assert.equal(ticks, before, 'ayni deger dinleyiciyi cagirmaz');
    RA.setRoundWriteLock(false);
    assert.equal(RA.isRoundWriteLocked(), false);
    assert.equal(ticks, before + 1);
    off();
    RA.setRoundWriteLock(true);
    assert.equal(ticks, before + 1, 'abonelik kalkar');
    RA.setRoundWriteLock(false);
  } finally {
    console.error = err;
  }
});

test('panels/log.js ve main.js kayit noktalarini cagirir', () => {
  const log = read('public/js/panels/log.js');
  assert.match(log, /from '\.\.\/round-actions\.js'/);
  for (const name of ['roundsHeaderActions()', 'roundRowActions(s)', 'isRoundWriteLocked()', 'onRoundActionsChange(']) {
    assert.ok(log.includes(name), name);
  }
  // v19 main.js bolmesi: hesap menusu main-account.js, finishCreate main-landing.js; sayimlar butun bolme dosyalarinda
  const main = read('public/js/main-account.js');
  const all = mainAll(read);
  assert.match(main, /from '\.\/account-menu\.js'/);
  assert.equal(count(all, "accountMenuRows('file', "), 1);
  assert.equal(count(all, "accountMenuRows('committee', "), 1);
  assert.ok(main.indexOf("accountMenuRows('file', ") > main.indexOf("t('Proje dosyasını indir (.nomos)…'"));
  assert.ok(main.indexOf("accountMenuRows('committee', ") > main.indexOf("t('Geri sayım…'"));
  assert.match(read('public/js/main-landing.js'), /function finishCreate\(res, name, username\)/);
  assert.ok(count(all, 'finishCreate(res, ') >= 3, 'tanim + iki cagri');
});

test('dogrulama: log.js kilidi yazma dugmelerine uygular, satir dugmelerini yayar; finishCreate uc adimi yapar', () => {
  const log = read('public/js/panels/log.js');
  // satir dugmeleri: yeniden adlandir, geri don, sil kilitte pasif
  assert.match(log, /disabled: lock, title: t\('Kaydı yeniden adlandır', 'Rename the save point'\)/);
  assert.match(log, /disabled: missing \|\| lock,\s*title: missing \? noFile : t\('Bu kayda geri dön', 'Return to this save point'\)/);
  assert.match(log, /title: t\('Sil', 'Delete'\), disabled: lock,/);
  assert.match(log, /^\s*\.\.\.roundRowActions\(s\),/m);
  // baslik: kayitli dugmeler eklenir, iki yazma dugmesi kilitte pasif (cizimde ve baglanti donusunde)
  const head = log.slice(log.indexOf('function renderSnapHead()'), log.indexOf('function renderSnapshots()'));
  assert.match(head, /snapHead\.append\(\.\.\.snapHeadExtra\)/);
  assert.match(head, /if \(lock\) b\.disabled = true;/);
  const sync = log.slice(log.indexOf('function syncOffline()'), log.indexOf('async function createSnapshot()'));
  assert.match(sync, /if \(isRoundWriteLocked\(\)\) for \(const b of \[snapSaveBtn, snapEndBtn\]\) if \(b\) b\.disabled = true;/);
  const main = read('public/js/main-landing.js');
  const fc = main.slice(main.indexOf('function finishCreate(res, name, username)'), main.indexOf('async function openProjectImport()'));
  for (const call of ['saveAuth(', 'rememberSession(', 'showCodeReveal(res, name)']) assert.match(fc, new RegExp(`^\\s*${call.replace(/[()]/g, (c) => `\\${c}`)}`, 'm'), call);
  const opi = main.slice(main.indexOf('async function openProjectImport()'), main.indexOf('async function openProjectImport()') + 1200);
  assert.match(opi, /const res = await mod\.importProjectDialog\(\);/);
  assert.match(opi, /if \(res && res\.token\) \{\s*finishCreate\(res, /);
});

// ---------------------------------------------------------------- MODULES ve index.html

const NEW_MODULES = [
  ['template-menu', './io/template-menu.js', 'initTemplateMenu'],
  ['roundplay-entry', './roundplay-entry.js', 'initRoundPlayEntry'],
  ['chronicle', './chronicle.js', 'initChronicle'],
];

test('MODULES: uc yeni satir sirayla present-remote sonrasinda; dosyalar, baglam notu, init({}) hata atmaz', async () => {
  const main = read('public/js/main-panels.js');
  const block = main.slice(main.indexOf('const MODULES = ['), main.indexOf('];', main.indexOf('const MODULES = [')));
  let last = block.indexOf("key: 'present-remote'");
  assert.ok(last > 0);
  for (const [key, p, fn] of NEW_MODULES) {
    const re = new RegExp(`\\{ key: '${key}', path: '${p.replace(/[./]/g, (c) => `\\${c}`)}', fn: '${fn}', label: \\['[^']+', '[^']+'\\] \\}`);
    const m = re.exec(block);
    assert.ok(m, key);
    assert.ok(m.index > last, `${key} sirasi`);
    last = m.index;
    const rel = `public/js/${p.slice(2)}`;
    assert.ok(exists(rel), rel);
    assert.match(read(rel).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
    const mod = await import(`../${rel}`);
    assert.equal(typeof mod[fn], 'function', `${rel} ${fn}`);
    assert.doesNotThrow(() => mod[fn]({}));
    assert.doesNotThrow(() => mod[fn]());
  }
  for (const rel of ['public/js/account-menu.js', 'public/js/round-actions.js', 'shared/public-viewer.js', 'shared/rounds.js']) {
    assert.match(read(rel).split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, `${rel} baglam notu`);
  }
});

test('index.html: dort CSS baglantisi prepared.css ile print.css arasinda sirayla; dosyalar bas yorumu tasir', () => {
  const html = read('public/index.html');
  const names = ['prepared.css', 'template.css', 'roundplay.css', 'chronicle.css', 'offline-base.css', 'print.css'];
  const order = names.map((f) => html.indexOf(`<link rel="stylesheet" href="/css/${f}">`));
  assert.ok(order.every((i) => i > 0), JSON.stringify(order));
  assert.deepEqual([...order].sort((a, b) => a - b), order);
  for (const f of names.slice(1, 5)) {
    assert.ok(exists(`public/css/${f}`), f);
    assert.match(read(`public/css/${f}`), /^\/\* Nomos: kurgusal Model BM kriz haritasi\. /, `${f} baslik yorumu`);
  }
});
