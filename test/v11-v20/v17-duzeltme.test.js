// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 inceleme duzeltmeleri (docs/denetim/paket3b-2026-11-16/
// inceleme-r1..r4.md, v17-duzeltme.md). Zararsiz bir egitim ve oyun yazilimi; "catisma", "kayip" sozcukleri masa
// oyununun soyut sayilaridir. Her test bir bulguyu davranisla sinar (kaynak duzenli ifadesi yok): saf islevler, gercek
// store.js ve gercek sunucu (os.tmpdir() altinda gecici veri, 127.0.0.1 port 0). DOM isteyenler v17-duzeltme-dom.test.js.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { io as ioc } from 'socket.io-client';
import { registerHooks } from 'node:module';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
const netFetch = globalThis.fetch;
globalThis.localStorage = memoryStorage();
globalThis.localStorage.setItem('nomos.lang', 'tr');
globalThis.sessionStorage = memoryStorage();
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.removeEventListener = () => {};
globalThis.document = {
  documentElement: { lang: 'tr', setAttribute() {}, dataset: {} },
  body: { classList: { contains: () => false, add() {}, remove() {}, toggle() {} }, dataset: {} },
  addEventListener() {}, removeEventListener() {}, querySelector: () => null, getElementById: () => null,
  createElement: () => ({ style: {}, classList: { add() {} }, setAttribute() {}, append() {} }),
};

const C = await import('../../server/chronicle.js');
const R = await import('../../server/chronicle-render.js');
const T = await import('../../server/template.js');
const { newSessionData, makeProfile } = await import('../../server/ops.js');
const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');
const core = await import('../../public/js/roundplay-core.js');
const { store } = await import('../../public/js/store.js');
const U = await import('../../public/js/updates.js');
const MENU = await import('../../public/js/io/template-menu.js');
const TPLC = await import('../../public/js/io/template.js');
const OB = await import('../../public/js/offline-base.js');
const FB = await import('../../public/js/basemap-fallback.js');
const CHR = await import('../../public/js/chronicle.js');
const { PUBLIC_VIEWER } = await import('../../shared/public-viewer.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---------------------------------------------------------------- R1-1: WebP ve GIF kucuk gorunumde ust bilgi

function riff(chunks) {
  const body = Buffer.concat(chunks.map(([id, data]) => {
    const head = Buffer.alloc(8);
    head.write(id, 0, 'latin1');
    head.writeUInt32LE(data.length, 4);
    return Buffer.concat([head, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
  }));
  const top = Buffer.alloc(12);
  top.write('RIFF', 0, 'latin1');
  top.writeUInt32LE(body.length + 4, 4);
  top.write('WEBP', 8, 'latin1');
  return Buffer.concat([top, body]);
}
const VP8L = ['VP8L', Buffer.from([0x2f, 0, 0, 0, 0])];
const WEBP_CLEAN = riff([VP8L]);
const WEBP_EXIF = riff([['VP8X', Buffer.alloc(10)], VP8L, ['EXIF', Buffer.from('Exif\0\0GPS-NOMOS-ISARET')]]);
const WEBP_XMP = riff([VP8L, ['XMP ', Buffer.from('<x:xmpmeta>GPS</x:xmpmeta>')]]);
function gif(ext = []) {
  return Buffer.concat([
    Buffer.from('GIF89a', 'latin1'), Buffer.from([1, 0, 1, 0, 0x80, 0, 0]), Buffer.from([0, 0, 0, 255, 255, 255]),
    Buffer.from([0x21, 0xff, 11]), Buffer.from('NETSCAPE2.0', 'latin1'), Buffer.from([3, 1, 0, 0, 0]),
    ...ext,
    Buffer.from([0x2c, 0, 0, 0, 0, 1, 0, 1, 0, 0, 2, 2, 0x44, 0x01, 0, 0x3b]),
  ]);
}
const GIF_CLEAN = gif();
const GIF_COMMENT = gif([Buffer.from([0x21, 0xfe, 16]), Buffer.from('GPS-NOMOS-ISARET', 'latin1'), Buffer.from([0])]);
const GIF_XMP = gif([Buffer.from([0x21, 0xff, 11]), Buffer.from('XMP DataXMP', 'latin1'), Buffer.from([4]), Buffer.from('GPS!', 'latin1'), Buffer.from([0])]);

function fakeMediaStore(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-duz-'));
  return {
    dir,
    async open(sid, id, { preview = false } = {}) {
      const key = `${id}${preview ? '.p' : ''}`;
      const f = files[key];
      if (!f) return null;
      const file = path.join(dir, key);
      fs.writeFileSync(file, f.bytes);
      return { file, bytes: f.bytes.length, mime: f.mime };
    },
  };
}
const LIM = { imageBytes: 2 * 1024 * 1024, mediaBytes: 40 * 1024 * 1024 };

test('R1-1: ust bilgi tasiyan WebP ve GIF kucuk gorunum kronolojiye gomulmez; temizi gomulur', async () => {
  assert.equal(C.hasForeignMeta(WEBP_CLEAN, 'image/webp'), false);
  assert.equal(C.hasForeignMeta(GIF_CLEAN, 'image/gif'), false);
  for (const [b, m] of [[WEBP_EXIF, 'image/webp'], [WEBP_XMP, 'image/webp'], [GIF_COMMENT, 'image/gif'], [GIF_XMP, 'image/gif'], [WEBP_CLEAN.subarray(0, 20), 'image/webp']]) {
    assert.equal(C.hasForeignMeta(b, m), true);
  }
  const jpeg = fs.readFileSync(new URL('fixtures/v12-gorsel2/foto-yon1.jpg', import.meta.url));
  const st = fakeMediaStore({
    md_webpexif0001: { bytes: jpeg, mime: 'image/jpeg' }, 'md_webpexif0001.p': { bytes: WEBP_EXIF, mime: 'image/webp' },
    md_gifcomm00001: { bytes: jpeg, mime: 'image/jpeg' }, 'md_gifcomm00001.p': { bytes: GIF_COMMENT, mime: 'image/gif' },
    md_webptemiz001: { bytes: jpeg, mime: 'image/jpeg' }, 'md_webptemiz001.p': { bytes: WEBP_CLEAN, mime: 'image/webp' },
    md_giftemiz0001: { bytes: jpeg, mime: 'image/jpeg' }, 'md_giftemiz0001.p': { bytes: GIF_CLEAN, mime: 'image/gif' },
  });
  try {
    const budget = { used: 0, full: false };
    assert.deepEqual(await C.embedImage(st, 's', { id: 'md_webpexif0001' }, budget, LIM), { ok: false, reason: 'dirty' });
    assert.deepEqual(await C.embedImage(st, 's', { id: 'md_gifcomm00001' }, budget, LIM), { ok: false, reason: 'dirty' });
    const w = await C.embedImage(st, 's', { id: 'md_webptemiz001' }, budget, LIM);
    assert.equal(w.ok, true);
    assert.equal(w.mime, 'image/webp');
    const g = await C.embedImage(st, 's', { id: 'md_giftemiz0001' }, budget, LIM);
    assert.equal(g.ok, true);
    assert.equal(Buffer.from(g.b64, 'base64').includes(Buffer.from('GPS')), false);
  } finally {
    fs.rmSync(st.dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- R1-2: ilk bayttan once kesilen kronoloji

class HttpErr extends Error {
  constructor(status, message, messageEn) { super(message); this.status = status; this.messageEn = messageEn; }
}
function chronicleHandler(session, extra = {}) {
  let handler = null;
  C.registerChronicleRoutes({ get: (p, fn) => { handler = fn; } }, {
    tokenOf: () => ({ session, profile: { id: 'p_admin', role: 'admin' } }),
    HttpError: HttpErr, lim: {}, db: { media: null }, loadRound: async () => ({ missing: true }), ...extra,
  });
  return handler;
}
function goneRes() {
  return {
    destroyed: true, headersSent: false, writableEnded: false, destroyCalls: 0,
    set() { return this; }, status() { return this; }, once() { return this; }, on() { return this; }, off() { return this; },
    write() { return true; }, end() {}, destroy() { this.destroyCalls++; },
  };
}

test('R1-2: istemci ilk bayttan once giderse kronoloji genel hata isleyicisine dusmez; arsivde tur okumasi durur', async () => {
  const s = newSessionData({ name: 'Kesik' });
  s.snapshots = [{ id: 'n_tur0000001', name: 'T1', createdAt: 1 }, { id: 'n_tur0000002', name: 'T2', createdAt: 2 }];
  const logged = [];
  const orig = console.error;
  console.error = (...a) => { logged.push(a.join(' ')); };
  try {
    for (const scope of ['public', 'all']) {
      const reads = [];
      const handler = chronicleHandler(s, { loadRound: async (sess, id) => { reads.push(id); return { missing: true }; } });
      const nexts = [];
      await handler({ params: { sid: s.id }, query: { scope } }, goneRes(), (e) => nexts.push(e));
      assert.deepEqual(nexts, [], `${scope}: next(hata) cagrilmadi`);
      assert.equal(reads.length, 0, `${scope}: istemci gitmisken tur dosyasi okunmadi`);
    }
  } finally {
    console.error = orig;
  }
  assert.deepEqual(logged, []);
  // dogrudan: check firlatinca ikinci tur okunmaz
  const calls = [];
  let n = 0;
  await assert.rejects(C.roundGameDates(s, async (sess, id) => { calls.push(id); return { missing: true }; }, () => { if (n++ >= 1) throw new Error('gitti'); }));
  assert.deepEqual(calls, ['n_tur0000001']);
});

// ---------------------------------------------------------------- R4-4 ve R3-12, R3-13: kronoloji metni

test('R4-4: sinir disi zaman damgasi kronolojiyi bozmaz ("zamani bilinmiyor"); R3-12 rozet ayri sozcuk; R3-13 hedef odaklanir', () => {
  const b = { id: 'b_zaman00001', text: 'Bülten', createdAt: 1e16, updatedAt: 1e16, pinned: true, vis: { mode: 'admin', names: [], deleted: 0 }, place: null, link: null, media: [] };
  const tl = R.buildTimeline({ bulletins: [b], rounds: [{ id: 'n_x', createdAt: 9e15 }], battles: [{ id: 'c_x', at: 1e300 }] });
  const days = R.groupByDay(tl, 'Europe/Istanbul');
  assert.deepEqual(days.map((d) => d.key), ['']);
  const html = R.renderBulletinStart(b, { lang: 'tr', tz: 'UTC', index: 1 });
  assert.doesNotMatch(html, /<time/);
  const ok = { ...b, createdAt: Date.UTC(2026, 2, 1, 10, 51), updatedAt: Date.UTC(2026, 2, 1, 11, 0) };
  const h3 = /<h3>([\s\S]*?)<\/h3>/.exec(R.renderBulletinStart(ok, { lang: 'tr', tz: 'UTC', index: 1 }))[1];
  const text = h3.replace(/<[^>]+>/g, '');
  assert.match(text, /Bülten Sabit/);
  assert.doesNotMatch(text, /[^\s]Görünürlük/);
  assert.match(text, / Görünürlük: Sadece Kriz Masası$/);
  const head = R.renderHead({ name: 'K', gameDate: null, now: Date.UTC(2026, 2, 1), tz: 'UTC', tzLabel: 'UTC', scope: 'public', lang: 'tr', counts: { bulletins: 0, rounds: 0, battles: 0 }, days: [], pinned: [] });
  assert.match(head, /<a class="skip" href="#timeline">/);
  assert.match(head, /<main id="timeline" tabindex="-1">/);
});

// ---------------------------------------------------------------- A: sablon

const P_ADMIN = 'p_admin0001';
const P_DEL = 'p_dele00001';
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });
function tplSource() {
  const s = newSessionData({ name: 'Kaynak' });
  s.profiles = [{ id: P_ADMIN, username: 'masa', role: 'admin' }, { id: P_DEL, username: 'lubnan', role: 'delegate' }];
  s.layers = [{ id: 'l_acik00001', name: 'Açık', order: 0, visibility: { mode: 'public' } }];
  const item = (id, by) => ({ id, type: 'marker', layerId: 'l_acik00001', title: id, geometry: pt(35, 33), visibility: { mode: 'public' }, createdBy: by });
  s.items = [item('i_admin0001', P_ADMIN), item('i_bos000001', ''), item('i_dele00001', P_DEL), item('i_gone00001', 'p_silinmis01')];
  s.settings = { ...s.settings, gameDate: '2031-04-05', conditions: { time: 'night', weather: 'rain' } };
  return s;
}

test('R4-3: silinmis taraf hesabinin cizdigi oge sablona girmez; istemci sayimi ayni kurali kullanir', () => {
  const s = tplSource();
  const { doc, dropped } = T.templateFromSession(s);
  assert.deepEqual(doc.items.map((i) => i.id).sort(), ['i_admin0001', 'i_bos000001']);
  assert.equal(dropped.partyItems, 2);
  assert.equal(TPLC.partyItemCount(s), 2);
  assert.equal(TPLC.templateStats(s).items, 2);
  // v17 acik nokta R4-3: indirme penceresinin "Gelmez" listesi kurali (silinmis hesap dahil) ve sunucunun dusurdugu sayiyi soyler
  const drawnRow = TPLC.notComingRows(TPLC.templateStats(s)).find((r) => typeof r === 'object');
  assert.deepEqual(drawnRow && [drawnRow.label, drawnRow.count], ['Taraf girişlerinin ve silinmiş girişlerin çizdiği öğeler', dropped.partyItems]);
  assert.ok(TPLC.notComingRows().every((r) => typeof r === 'string'), 'ice aktarma ekrani: yalniz metin');
  // sablon dosyasi (profil listesi yok): hic oge dusmez, dosya zaten ayiklanmistir
  assert.equal(TPLC.partyItemCount({ items: doc.items }), 0);
  // ice aktarma yolu degismedi: profilsiz sablonda createdBy dolu oge de gelir (dosya ayiklanmis sayilir)
  const again = T.sessionFromTemplate({ ...doc, items: [...doc.items, { ...doc.items[0], id: 'i_elle00001', createdBy: 'p_baska0001' }] },
    { name: 'Yeni', nameEn: '', admin: makeProfile({ username: 'yeni', role: 'admin', passHash: 'x', canEdit: true }) });
  assert.equal(again.items.length, 3);
});

test('R1-6: tarih kaydi olmayan eski turdan sablonda (dates=1) tarih gelmez; tarihli turda turun tarihi', () => {
  const s = tplSource();
  const oldRound = { data: { layers: s.layers, items: s.items, countries: {} }, rawKeys: ['layers', 'items', 'countries'], name: 'Eski tur' };
  const a = T.templateFromSession(s, { round: oldRound, withDates: true }).doc;
  assert.equal(a.settings.gameDate, undefined);
  assert.equal(a.settings.conditions, undefined);
  // oynatici ayni turu "Oyun tarihi kaydedilmemis" diye gosterir
  assert.equal(core.dateText(oldRound.data), 'Oyun tarihi kaydedilmemiş');
  const dated = { data: { ...oldRound.data, gameDate: '2031-03-10', conditions: { time: 'night', weather: 'fog' } }, rawKeys: [...oldRound.rawKeys, 'gameDate', 'conditions'], name: 'Yeni tur' };
  const b = T.templateFromSession(s, { round: dated, withDates: true }).doc;
  assert.equal(b.settings.gameDate, '2031-03-10');
  assert.deepEqual(b.settings.conditions, { time: 'night', weather: 'fog' });
  // tur yoksa bugunku hal; kutu kapaliysa hic tarih yok
  assert.equal(T.templateFromSession(s, { withDates: true }).doc.settings.gameDate, '2031-04-05');
  assert.equal(T.templateFromSession(s, { round: dated }).doc.settings.gameDate, undefined);
});

test('R2-4: baglanti yokken "Sablon dosyasi indir" satiri pasif ve nedeni yazili; baglantida etkin', () => {
  const [off] = MENU.templateMenuRows({ admin: true, viewing: false, connected: false }, () => {});
  assert.equal(off.disabled, true);
  assert.equal(off.title, 'Bağlantı yokken şablon hazırlanamaz');
  const [on] = MENU.templateMenuRows({ admin: true, viewing: false, connected: true }, () => {});
  assert.equal(on.disabled, false);
  assert.match(on.title, /yeni komite/);
});

// ---------------------------------------------------------------- B: oynatici cekirdegi

test('R4-5: sunumda canlida silinmis herkese acik oge, katmani canlida bos kaldi diye dusmez; gizli katman yine daraltir', () => {
  const layer = (id, mode) => ({ id, name: id, order: 0, visibility: { mode } });
  const it = (id, layerId, mode = 'inherit') => ({ id, type: 'marker', layerId, title: id, geometry: pt(30, 40), visibility: { mode } });
  const live = {
    session: { id: 's_x', name: 'K', settings: {} }, me: { id: 'p_a', role: 'admin' }, profiles: [], groups: [], bulletins: [], log: [],
    // L_masa canlida yalniz Kriz Masasina acik ve icinde herkese acik oge kalmadi; L_gizli canlida gizlendi
    layers: [layer('l_masa00001', 'admin'), layer('l_gizli0001', 'admin')],
    items: [],
    countries: {},
  };
  const round = {
    layers: [layer('l_masa00001', 'admin'), layer('l_gizli0001', 'public'), layer('l_silik0001', 'public')],
    items: [it('i_xxxxxxxx', 'l_masa00001', 'public'), it('i_zzzzzzzz', 'l_gizli0001'), it('i_yyyyyyyy', 'l_silik0001')],
    countries: {},
  };
  const v = core.publicRoundView(live, round);
  assert.deepEqual(v.items.map((i) => i.id).sort(), ['i_xxxxxxxx', 'i_yyyyyyyy']);
  assert.deepEqual(v.layers.map((l) => l.id).sort(), ['l_masa00001', 'l_silik0001']);
  // yalniz daraltma: sonuc turun kendi herkese acik suzmesinin alt kumesi
  const base = filterStateFor(core.composeRoundState(live, round), PUBLIC_VIEWER);
  for (const i of v.items) assert.ok(base.items.some((x) => x.id === i.id));
  for (const l of v.layers) assert.ok(base.layers.some((x) => x.id === l.id));
});

test('R3-3: gezinme tuslari sekme listesinde, menude ve panellerde onlarindir; Esc her yerde cikar', () => {
  const target = (owned) => ({ tagName: 'BUTTON', closest: (sel) => (owned && sel === core.OWN_KEYS_SELECTOR ? {} : null) });
  for (const key of ['ArrowLeft', 'ArrowRight', 'PageDown', 'PageUp', 'Home', 'End']) {
    assert.equal(core.keyAction({ key, target: target(true) }), null, key);
    assert.notEqual(core.keyAction({ key, target: target(false) }), null, key);
  }
  assert.equal(core.keyAction({ key: 'Escape', target: target(true) }), 'exit');
  assert.equal(core.keyAction({ key: 'ArrowRight', target: { tagName: 'BODY' } }), 'next', 'closest olmayan hedef');
  for (const sel of ['[role="tab"]', '[role="menuitem"]', '#left-panel']) assert.ok(core.OWN_KEYS_SELECTOR.includes(sel));
});

test('R3-4: yuklenemeyen adimda serit metni haritanin degismedigini soyler', () => {
  const base = core.stripText({ id: 'n_1', name: 'Tur 1: Açılış' }, { n: 1, m: 4 });
  assert.equal(core.stripStatusText(base, { failed: true }), 'Tur 1: Açılış (1/4), salt okunur önizleme: yüklenemedi, harita değişmedi');
  assert.equal(core.stripStatusText(base, { loading: true }), `${base} · Yükleniyor…`);
  assert.equal(core.stripStatusText(base), base);
  const pres = core.stripText({ id: 'n_1', name: 'Gizli ad' }, { presenting: true, n: 1, m: 4 });
  assert.doesNotMatch(core.stripStatusText(pres, { failed: true }), /Gizli ad/);
});

// ---------------------------------------------------------------- B: store

const ADMIN = { id: 'p_admin0000', role: 'admin', username: 'masa', displayName: 'Kriz Masası' };
const LAYER = { id: 'l_aaaaaaaa', name: 'K', order: 0, visibility: { mode: 'public', isPublic: true, allowedProfiles: [], allowedGroups: [] } };
const item = (id, t, title) => ({ id, type: 'marker', layerId: LAYER.id, title, geometry: pt(30, 40), visibility: { mode: 'inherit' }, createdAt: 1000, updatedAt: t });
function liveState() {
  return {
    session: { id: 's_duzeltme', name: 'K', settings: {} }, me: ADMIN, profiles: [ADMIN], groups: [], layers: [LAYER],
    items: [item('i_aaaaaaaa', 5000, 'A'), item('i_bbbbbbbb', 5000, 'B')], countries: {}, bulletins: [], log: [], online: [],
  };
}
const ROUND = { layers: [LAYER], items: [item('i_aaaaaaaa', 2000, 'A eski'), item('i_cccccccc', 2000, 'C')], countries: {} };

test('R3-5: onizleme adimi degisiklik ayrintisinda preview tasir (ust cubuk "Kaydediliyor" demez)', () => {
  store.setState(liveState());
  const got = [];
  const off = store.on('change', (d) => got.push(d));
  store.setPreview({ key: 'n_round0001', data: ROUND });
  store.setPreview({ key: 'n_round0002', data: { ...ROUND, items: [] } });
  store.setPreview(null);
  off();
  assert.equal(got.length, 3);
  assert.ok(got.every((d) => d.preview === true));
});

test('R2-5: onizlemeden cikinca giristeki tekli secim (oge canlida varsa) ve arac geri gelir', () => {
  store.setState(liveState());
  store.setTool('measure');
  store.select({ kind: 'item', id: 'i_aaaaaaaa' });
  store.setPreview({ key: 'n_round0001', data: ROUND });
  assert.equal(store.selection, null);
  assert.equal(store.tool, 'select');
  store.setPreview({ key: 'now', data: null });
  store.setPreview(null);
  assert.deepEqual(store.selection, { kind: 'item', id: 'i_aaaaaaaa' });
  assert.equal(store.tool, 'measure');
  // oge onizleme sirasinda canlida silinirse secim geri gelmez
  store.setTool('select');
  store.select({ kind: 'item', id: 'i_bbbbbbbb' });
  store.setPreview({ key: 'n_round0001', data: ROUND });
  store.applyPatch({ rev: 2, items: { upsert: [], remove: ['i_bbbbbbbb'] } });
  store.setPreview(null);
  assert.equal(store.selection, null);
});

test('R4-2: Gelismeler onizlemede canli durumu okur; "Tumunu okundu say" kaydi bozulmaz', () => {
  store.setState(liveState());
  const seen = U.snapshotSeen(U.updatesView(store), 6000);
  store.setPreview({ key: 'n_round0001', data: ROUND });
  assert.ok(store.view().items.some((i) => i.id === 'i_cccccccc'), 'gorunum turun haritasi');
  const r = U.computeUpdates(U.updatesView(store), seen, { gone: !store.isOtherEye() });
  assert.equal(r.count, 0, 'canlida degisen yok');
  // "Tumunu okundu say" onizlemede: Kriz Masasinin kendi gozu, canli durum
  const after = U.snapshotSeen(U.updatesView(store), 7000);
  store.setPreview(null);
  assert.equal(U.computeUpdates(store.view(), after, { gone: true }).count, 0);
  // taraf gozu ve sunum store.view() okur (degismedi)
  store.setPresenting(true);
  assert.equal(U.updatesView(store), store.view());
  store.setPresenting(false);
});

// ---------------------------------------------------------------- D: altlik

test('R3-7: cevrimdisi kara dogu ve bati dunya kopyalarinda da cizilir', () => {
  const ring = [[10, 0], [20, 0], [20, 10], [10, 0]];
  assert.deepEqual(OB.WORLD_SHIFTS, [-360, 0, 360]);
  const ll = OB.landLatLngs([ring], OB.WORLD_SHIFTS);
  assert.equal(ll.length, 3);
  assert.deepEqual(ll.map((p) => p[0][0]), [[0, -350], [0, 10], [0, 370]]);
  assert.deepEqual(OB.landLatLngs([ring]), [[ring.map((p) => [p[1], p[0]])]], 'varsayilan tek kopya');
});

test('R4-6: basarili "Yeniden dene"den sonraki ilk dusus "yine yuklenemedi" demez', () => {
  let clock = 1000;
  const calls = { apply: [], notify: 0, again: 0 };
  const handlers = new Map();
  const layer = {
    on(type, fn) { if (!handlers.has(type)) handlers.set(type, new Set()); handlers.get(type).add(fn); return this; },
    off(type, fn) { const s = handlers.get(type); if (s) s.delete(fn); return this; },
    fire(type, e = {}) { for (const fn of [...(handlers.get(type) || [])]) fn({ type, tile: { dataset: {} }, ...e }); },
  };
  const ctl = FB.createFallbackController({
    basemaps: { 'political-dark': {}, 'offline-dark': { offline: true } },
    apply: (key, opts) => { calls.apply.push([key, opts.reason]); return Promise.resolve(true); },
    now: () => clock, setTimer: () => null, clearTimer: () => {},
    storage: memoryStorage(), notify: () => { calls.notify += 1; }, notifyAgain: () => { calls.again += 1; },
  });
  const fail = () => { for (let i = 0; i < 20; i++) layer.fire('tileloadstart'); for (let i = 0; i < 20; i++) layer.fire('tileerror'); };
  ctl.resolve('political-dark', 'user');
  ctl.watch([layer], 'political-dark');
  fail();
  assert.equal(calls.notify, 1);
  ctl.retry();
  ctl.resolve('political-dark', 'retry');
  ctl.watch([layer], 'political-dark');
  for (let i = 0; i < 10; i++) { layer.fire('tileloadstart'); layer.fire('tileload'); }
  clock += 60 * 60 * 1000;
  ctl.watch([layer], 'political-dark');
  fail();
  assert.equal(calls.again, 0, 'yine metni yok');
  // basarisiz yeniden deneme yine "yine" der
  ctl.retry();
  ctl.resolve('political-dark', 'retry');
  ctl.watch([layer], 'political-dark');
  fail();
  assert.equal(calls.again, 1);
});

// ---------------------------------------------------------------- C: kronoloji istemcisi

test('R3-10: "indirildi" bildirimi tanimli ok turunde; "hazirlaniyor" bildirimi is bitince kalkar', async () => {
  const toasts = [];
  const mk = (msg, kind) => { const n = { msg, kind, removed: false, remove() { this.removed = true; } }; toasts.push(n); return n; };
  const html = '<!doctype html><html><body></body></html>';
  const env = {
    fetch: async () => ({ ok: true, status: 200, text: async () => html, headers: { get: () => 'attachment; filename="k.html"' } }),
    token: () => 't', sid: () => 's_x', download: () => {}, toast: mk, tz: () => 'UTC',
  };
  const r = await CHR.downloadChronicle({ scope: 'public' }, env);
  assert.equal(r.ok, true);
  assert.deepEqual(toasts.map((x) => [x.kind, x.removed]), [['info', true], ['ok', false]]);
  // hata durumunda da hazirlaniyor bildirimi kalkar
  toasts.length = 0;
  const bad = await CHR.downloadChronicle({ scope: 'public' }, { ...env, fetch: async () => { throw new Error('ag'); } });
  assert.equal(bad.ok, false);
  assert.deepEqual(toasts.map((x) => [x.kind, x.removed]), [['info', true], ['error', false]]);
});

// ---------------------------------------------------------------- gercek sunucu

async function withServer(opts, fn) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-duz-'));
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    async http(method, url, body, { token, signal } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), signal });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text, headers: res.headers };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, op: (kind, p = {}) => new Promise((r) => sock.emit('op', { kind, ...p }, r)) };
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const s of socks) { s.removeAllListeners(); s.disconnect(); }
    await srv.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}
const PW = 'duzeltme-sifre-17';

test('R1-4, R1-5: sablon ucunda hata yanitlari da no-store, basarida ETag yok; dizi ya da nesne parametre 400', async () => {
  await withServer({}, async (api) => {
    const made = (await api.http('POST', '/api/sessions', { name: 'Kaynak', adminUsername: 'masa', adminPassword: PW })).data;
    const sid = made.sessionId;
    const url = `/api/sessions/${sid}/template`;
    const r401 = await api.http('GET', url);
    assert.equal(r401.status, 401);
    assert.equal(r401.headers.get('cache-control'), 'no-store');
    const r404 = await api.http('GET', `${url}?round=n_yok0000001`, undefined, { token: made.token });
    assert.equal(r404.status, 404);
    assert.equal(r404.headers.get('cache-control'), 'no-store');
    const ok = await api.http('GET', url, undefined, { token: made.token });
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('etag'), null);
    assert.equal(ok.headers.get('cache-control'), 'no-store');
    assert.equal(ok.data.template, true);
    for (const q of ['round=n_aaaaaaaa&round=n_bbbbbbbb', 'round[]=n_aaaaaaaa', 'round[a]=n_aaaaaaaa', 'dates=1&dates=1']) {
      const r = await api.http('GET', `${url}?${q}`, undefined, { token: made.token });
      assert.equal(r.status, 400, q);
      assert.ok(r.data.error && r.data.errorEn && r.data.error !== r.data.errorEn, 'iki dilli');
    }
    // rol denetimi yine once: delege 403 alir, parametre ne olursa olsun
    const admin = await api.connect(made.token);
    const del = await admin.op('profile:create', { username: 'lubnan', password: 'delege-sifre', role: 'delegate', displayName: 'Lübnan' });
    assert.equal(del.ok, true, del.error);
    const login = await api.http('POST', '/api/login', { code: made.code, username: 'lubnan', password: 'delege-sifre' });
    const r403 = await api.http('GET', `${url}?round[]=x`, undefined, { token: login.data.token });
    assert.equal(r403.status, 403);
  });
});

test('R1-3: iptal edilen proje dosyasi on gecisi yuvayi hemen birakir (sablon 503 almaz)', async () => {
  // Boyut on gecisi (routes.js streamExport): disa aktarma tahmini ice aktarma sinirina yakinsa turlar bir kez okunur.
  // Sinir kucuk tutulur, turlar buyuk: on gecis yuzlerce ms surer. Kesilen istekten sonra yuva o sure dolmadan bosalmali.
  await withServer({ limits: { importBytes: 64 * 1024 } }, async (api) => {
    const made = (await api.http('POST', '/api/sessions', { name: 'Buyuk', adminUsername: 'masa', adminPassword: PW })).data;
    const admin = await api.connect(made.token);
    const lr = await admin.op('layer:create', { layer: { name: 'L', visibility: { mode: 'public' } } });
    assert.equal(lr.ok, true, lr.error);
    const pad = 'x'.repeat(6000);
    for (let i = 0; i < 300; i++) {
      const r = await admin.op('item:create', { item: { type: 'marker', layerId: lr.data.layer.id, title: `O${i}`, description: pad, geometry: pt(30 + (i % 50) / 10, 40) } });
      if (!r.ok) assert.fail(r.error);
    }
    for (let i = 0; i < 30; i++) { const r = await admin.op('snapshot:create', { name: `T${i}` }); if (!r.ok) assert.fail(r.error); }
    const auth = { Authorization: `Bearer ${made.token}` };
    const tplReady = async () => (await netFetch(`${api.base}/api/sessions/${made.sessionId}/template`, { headers: auth }).then((r) => r.arrayBuffer().then(() => r.status)));
    // tam on gecis + yazim suresi (olcu)
    let t0 = Date.now();
    const full = await netFetch(`${api.base}/api/sessions/${made.sessionId}/export`, { headers: auth });
    let firstByte = Date.now() - t0;
    await full.arrayBuffer();
    // ilk bayt on gecisten sonra gelir: on gecis suresi en az bu kadar
    assert.ok(firstByte > 30, `on gecis olculebilir olmali (${firstByte} ms)`);
    // kesilen istek
    const ac = new AbortController();
    t0 = Date.now();
    const p = netFetch(`${api.base}/api/sessions/${made.sessionId}/export`, { headers: auth, signal: ac.signal }).catch(() => null);
    await wait(25);
    ac.abort();
    await p;
    let status = 503;
    while (status === 503 && Date.now() - t0 < 10000) { status = await tplReady(); if (status === 503) await wait(10); }
    const freed = Date.now() - t0;
    assert.equal(status, 200);
    assert.ok(freed < firstByte, `yuva ${freed} ms sonra bosaldi; tam on gecis ${firstByte} ms`);
  });
});

// v17 acik nokta R2-7 (docs/denetim/paket3b-2026-11-16/v17-adlandirma.md): "sunum yongasi taze acilista kurulmuyor"
// bulgusu urun hatasi degil, olcum duzeneginden geliyordu. Playwright'in esli (sync) API'sinde bir route kuruluyken
// tarayicinin BUTUN istekleri (localhost dahil) Python tarafinda karar bekler; time.sleep sirasinda olay islenmez, modul
// importlari asili kalir ve hicbir modul (geri al, lejant, sol panel, yonga) kurulmaz. page.wait_for_timeout ile 8/8
// yonga geliyor. Buradaki test incelemenin kod okumasindaki iki varsayimi sabitler: ust cubuk modullerden ONCE ve bir
// kez kurulur (yongayi silecek ikinci clear(right) yok), modul kurulurken rol bellidir (rol degisince sayfa yenilenir).
test('R2-7: ust cubuk modullerden once ve bir kez kurulur; modul kurulurken rol bilinir; yonga modulu listede', () => {
  // v19 main.js bolmesi: enterApp ve buildTopbar main-app.js, MODULES main-panels.js; sayimlar butun bolme dosyalarinda
  const rd = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
  const main = rd('public/js/main-app.js');
  const all = mainAll(rd);
  const enter = main.slice(main.indexOf('async function enterApp()'), main.indexOf('function buildTopbar()'));
  assert.equal(all.split(/\bbuildTopbar\(\);/).length - 1, 1, 'buildTopbar() tek cagri');
  assert.ok(enter.indexOf('buildTopbar();') > 0 && enter.indexOf('buildTopbar();') < enter.indexOf('await loadModules(MODULES.filter('), 'ust cubuk modullerden once');
  assert.ok(enter.indexOf("initialRole = store.raw.me.role;") < enter.indexOf('await loadModules(MODULES.filter('), 'rol modullerden once bilinir');
  assert.match(rd('public/js/main-panels.js'), /\{ key: 'present-remote', path: '\.\/present-remote\.js', fn: 'initPresentRemote'/);
  assert.match(main, /if \(session\.id !== initialSessionId \|\| me\.role !== initialRole\) \{[\s\S]{0,300}location\.reload\(\)/, 'rol degisince yeniden yukleme');
  // topbar-right'i temizleyen tek yer buildTopbar
  assert.equal(all.split("$('#topbar-right')").length - 1, 1);
});
