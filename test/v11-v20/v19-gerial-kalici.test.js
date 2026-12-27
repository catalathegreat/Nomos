// v19 geri kolu: kalici geri alma gecmisi (kullanici karari 22 Kasim: "ctrl+z icin gecmis korunsun").
// Kurgusal Model BM kriz haritasi (gercek zamanli harita simulasyonu, zararsiz egitim yazilimi): Kriz Masasinin
// "yaptigimi geri al" sirasi sunucu kapanip acilinca da kalir. Saf testler server/undo.js'in dump / yukleme yolunu,
// veri klasoru testleri server/db.js'in dosya yolunu (arsiv, cop, bozuk dosyadan kurtarma), canli testler ayni veri
// klasoruyle iki kez acilan sunucuyu dener. Canli sunucular os.tmpdir() altinda, 127.0.0.1 port 0'da acilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyOp, newSessionData, makeProfile, upgradeSession } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory, HISTORY_DISK_BYTES } from '../../server/undo.js';
import { createDb } from '../../server/db.js';
import { createBackups } from '../../server/backup.js';
import { kosulBekle, bariyer } from '../yardimcilar/bekle.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const TAB = 'kaliciSekme_000000001';
const TAB2 = 'kaliciSekme_000000002';
const TAB3 = 'kaliciSekme_000000003';
const TMP_ROOT = process.env.NOMOS_TEST_TMP || os.tmpdir();
const tmp = (name) => fs.mkdtempSync(path.join(TMP_ROOT, `nomos-v19-gerial-${name}-`));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Diskin yerine Map: dump'in metni kimlik basina durur; yukleme ayristirilmis belgeyi verir (db.readHistory gibi)
function memStore() {
  const files = new Map();
  return {
    files,
    load: (sid) => (files.has(sid) ? JSON.parse(files.get(sid)) : null),
    persist(h, s) {
      const d = h.dump(s);
      if (!d) return null;
      if (d.text === '') files.delete(s.id); else files.set(s.id, d.text);
      d.done();
      return d;
    },
  };
}

// realtime.js op akisinin aynisi (test/v12-gerial.test.js scene ile ayni kalip)
function scene({ store = memStore(), limits = {}, s: given = null, log } = {}) {
  let s = given;
  let admin;
  let admin2;
  let d;
  if (!s) {
    admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
    admin2 = makeProfile({ username: 'masa2', displayName: 'İkinci Masa', role: 'admin', passHash: FAKE_HASH });
    d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
    s = newSessionData({ name: 'Kalıcı geri al', admin });
    s.profiles.push(admin2, d);
  } else {
    admin = s.profiles.find((p) => p.username === 'masa');
    admin2 = s.profiles.find((p) => p.username === 'masa2');
    d = s.profiles.find((p) => p.username === 'delege');
  }
  const history = createHistory({ ...limits, load: store.load, ...(log ? { log } : {}) });
  let clock = 1_000_000;
  const tick = (ms = 5000) => { clock += ms; return clock; };
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {}, at = tick() } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    const recorded = before ? history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: at }) : null;
    return { res, recorded, data: res.data };
  };
  const hist = (dir, { by = admin, tab = TAB } = {}) => act(dir === 'undo' ? 'history:undo' : 'history:redo', {}, {
    by, tab, ctx: { history: history.forTab(s, by, tab) },
  });
  const itemOf = (id) => s.items.find((x) => x.id === id) || null;
  return {
    s, admin, admin2, d, history, store, act, hist, itemOf, tick,
    info: (tab = TAB, by = admin) => history.info(s, by, tab),
    save: () => store.persist(history, s),
  };
}

// Sunucunun kapanip acilmasi: oturum diskten yeniden okunur (JSON), gecmis yeni bir createHistory'ye yuklenir
function restart(sc, opts = {}) {
  const s2 = JSON.parse(JSON.stringify(sc.s));
  upgradeSession(s2, () => {});
  return scene({ store: sc.store, s: s2, ...opts });
}

// ---------------------------------------------------------------- 1. saf: dump ve yukleme

test('kalici: tasima ve silme yeniden acilistan sonra geri ve ileri alinir; ust bilgi ayni', () => {
  const A = scene();
  const layer = A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const a = A.act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'A Ordusu', geometry: pt() } }).data.item;
  A.act('item:update', { id: a.id, patch: { geometry: pt(36, 34) } });
  const b = A.act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'B Ordusu', geometry: pt(30, 30) } }).data.item;
  A.act('item:delete', { id: b.id });
  const infoA = A.info();
  assert.equal(infoA.undo, 5);
  const d = A.save();
  assert.ok(d && d.text.length > 0, 'gecmis metni yazildi');
  assert.equal(A.save(), null, 'degismeyen gecmis yeniden yazilmaz');

  const B = restart(A);
  assert.deepEqual(B.info(), infoA, 'sira ve ust bilgi yeniden acilista ayni');
  const u1 = B.hist('undo');
  assert.equal(u1.data.history.applied, 1);
  assert.equal(B.itemOf(b.id).title, 'B Ordusu', 'silinen oge ayni kimlikle doner');
  B.hist('undo');
  assert.equal(B.itemOf(b.id), null, 'olusturma geri alindi');
  B.hist('undo');
  assert.deepEqual(B.itemOf(a.id).geometry.coordinates, [35.5, 33.9], 'tasima geri alindi');
  B.hist('redo');
  assert.deepEqual(B.itemOf(a.id).geometry.coordinates, [36, 34], 'ileri alma calisir');
  assert.equal(B.info().undo, 3);
  assert.equal(B.info().redo, 2);
  // ikinci yeniden acilis: ileri alma sirasi da kalir
  B.save();
  const C = restart(B);
  assert.equal(C.info().redo, 2);
  C.hist('redo');
  assert.equal(C.itemOf(b.id).title, 'B Ordusu');
});

test('kalici: gecmise hic dokunulmamis komitenin dump\'i bos doner, dosya silinmez; delegenin hamlesi dokunmaz', () => {
  const A = scene();
  const layer = A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  A.save();
  const kept = A.store.files.get(A.s.id);
  const B = restart(A);
  // gecmise erisilmedi (Kriz Masasi baglanmadi): dump null, dosya oldugu gibi
  assert.equal(B.history.dump(B.s), null);
  assert.equal(B.save(), null);
  assert.equal(B.store.files.get(B.s.id), kept);
  // delege bir sey degistirir: gecmis yine yazilmaz (dosya korunur)
  B.act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Delege', geometry: pt() } }, { by: B.d });
  assert.equal(B.s.items.length, 1);
  assert.equal(B.save(), null);
  assert.equal(B.store.files.get(B.s.id), kept);
  assert.equal(B.info().undo, 1);
});

test('kalici: kayit noktasina donus yuklenmemis gecmisi de siler (dosya bos yazilir)', () => {
  const A = scene();
  A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  A.act('snapshot:create', { name: 'Kayıt 1' });
  A.act('layer:create', { layer: { name: 'İkinci', visibility: { mode: 'public' } } });
  A.save();
  const B = restart(A);
  const round = B.s.snapshots[0];
  assert.ok(round && round.data, 'saf islemde kayit noktasi icerigi baslikta');
  const res = applyOp(B.s, B.admin, { kind: 'snapshot:restore', id: round.id }, {});
  // realtime.js gibi: islem sonrasi record; 'clear' sinifi butun siralari siler (gecmis once yuklenir)
  B.history.record(B.s, { profile: B.admin, tab: TAB, op: { kind: 'snapshot:restore' }, res, before: null });
  const d = B.save();
  assert.ok(d, 'temizlenen gecmis yazilir');
  assert.equal(d.text, '');
  assert.equal(B.store.files.has(B.s.id), false, 'dosya kalkti');
  assert.equal(B.info().undo, 0);
});

test('kalici: disk tavani yalniz en yeni adimlari yazar (her siranin ustten kesintisiz kismi); bellekteki sira tam', () => {
  const A = scene();
  const layer = A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const ids = [];
  for (let i = 0; i < 6; i++) {
    ids.push(A.act('item:create', { item: { type: 'marker', layerId: layer.id, title: `Birlik ${i} ${'x'.repeat(2000)}`, geometry: pt(30 + i, 30) } }).data.item.id);
  }
  assert.equal(A.info().undo, 7);
  // kucuk tavanla dump: 6 ogenin hepsi sigmaz
  const small = createHistory({ diskBytes: 9000, load: A.store.load });
  // ayni siralari kucuk tavanli gecmise tasimak icin once tam dump, sonra yukle
  A.save();
  const full = JSON.parse(A.store.files.get(A.s.id));
  assert.equal(full.queues[0].undo.length, 7);
  const s2 = JSON.parse(JSON.stringify(A.s));
  assert.equal(small.info(s2, A.admin, TAB).undo, 7, 'yukleme tavandan bagimsiz');
  small.record(s2, {}); // dokunmaz
  // zorla yazim: siralari degistiren bir islem
  const before = captureHistory(s2, captureState(s2));
  const res = applyOp(s2, A.admin, { kind: 'item:update', id: ids[5], patch: { title: 'Son' } });
  small.record(s2, { profile: A.admin, tab: TAB, op: { kind: 'item:update', id: ids[5], patch: { title: 'Son' } }, res, before, now: 9_000_000 });
  assert.equal(small.info(s2, A.admin, TAB).undo, 8, 'bellekte sekiz adim');
  const d = small.dump(s2);
  assert.ok(d.text.length <= 9000, `metin tavanin altinda (${d.text.length})`);
  const doc = JSON.parse(d.text);
  const kept = doc.queues[0].undo;
  assert.ok(kept.length >= 1 && kept.length < 8, `kesilen sira (${kept.length})`);
  assert.equal(kept[kept.length - 1].kind, 'item:update', 'en yeni adim yazildi');
  assert.ok(Buffer.byteLength(d.text) <= 9000);
  // tek basina tavani asan en yeni adim: o sira hic yazilmaz (eskisini ustune koymak sirayi bozardi)
  const tiny = createHistory({ diskBytes: 400, load: A.store.load });
  const s3 = JSON.parse(JSON.stringify(A.s));
  tiny.info(s3, A.admin, TAB);
  const b3 = captureHistory(s3, captureState(s3));
  const r3 = applyOp(s3, A.admin, { kind: 'item:update', id: ids[0], patch: { title: 'y'.repeat(3000) } });
  tiny.record(s3, { profile: A.admin, tab: TAB, op: { kind: 'item:update', id: ids[0], patch: { title: 'y' } }, res: r3, before: b3, now: 9_100_000 });
  assert.equal(tiny.dump(s3).text, '', 'hicbir adim sigmadi: dosya bos');
  assert.equal(HISTORY_DISK_BYTES, 4 * 1024 * 1024);
});

test('kalici: bozuk ya da yabanci gecmis belgesi komiteyi acar, bos gecmisle baslar ve iki dilli gunluk satiri yazar', () => {
  for (const bad of [{ v: 99 }, { v: 1, sid: 's_baskasi01', queues: [] }, { v: 1, queues: [{ profileId: 'p', tab: TAB, undo: [{ kind: 'profile:create' }] }] }, 'metin', [1, 2]]) {
    const A = scene();
    A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
    A.store.files.set(A.s.id, JSON.stringify(bad && typeof bad === 'object' && !Array.isArray(bad) && bad.v === 1 && !bad.sid ? { ...bad, sid: A.s.id } : bad));
    const lines = [];
    const B = restart(A, { log: (m) => lines.push(m) });
    assert.equal(B.info().undo, 0, JSON.stringify(bad));
    assert.equal(lines.length, 1, JSON.stringify(bad));
    assert.match(lines[0], /geri alma geçmişi okunamadı/);
    assert.match(lines[0], /undo history could not be read/);
    // bozuk dosya bir sonraki kayitta yenisiyle degisir (bos gecmis: dosya kalkar)
    const d = B.save();
    assert.ok(d, 'bozuk dosya ezilmek uzere isaretli');
    assert.equal(B.store.files.has(B.s.id), false);
  }
  // yukleyici firlatirsa da komite acilir
  const lines = [];
  const A = scene();
  const h = createHistory({ load: () => { throw new Error('EBUSY'); }, log: (m) => lines.push(m) });
  assert.equal(h.info(A.s, A.admin, TAB).undo, 0);
  assert.equal(lines.length, 1);
  assert.match(lines[0], /undo history could not be read/);
});

test('kalici: yeniden acilista sahipsiz sira ayni Kriz Masasi hesabinin yeni sekmesine gecer; baska hesap almaz; ayni anahtar once', () => {
  const A = scene();
  const layer = A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  A.act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'A', geometry: pt() } });
  A.act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'B', geometry: pt() } }, { tab: TAB2 });
  A.save();
  // tarayici da kapandi: yeni sekme anahtari (TAB3)
  const B = restart(A);
  assert.equal(B.info(TAB, B.admin2).undo, 0, 'baska Kriz Masasi hesabi devralmaz');
  const got = B.info(TAB3);
  assert.equal(got.undo, 1, 'en son kullanilan sahipsiz sira (TAB2) yeni sekmeye gecti');
  assert.equal(got.undoStep.title, 'B');
  assert.equal(B.info(TAB).undo, 2, 'kendi anahtariyla gelen sekme kendi sirasini alir');
  assert.equal(B.info('kaliciSekme_000000004').undo, 0, 'sahipsiz sira kalmadi');
  // delege anahtar bilse de sira acilmaz
  assert.equal(B.info(TAB, B.d).undo, 0);
  // devralma kalici: kaydedip yeniden acinca TAB3'un sirasi TAB3'te
  B.save();
  const C = restart(B);
  assert.equal(C.info(TAB3).undoStep.title, 'B');
});

test('kalici: ayni sekli paylasan onceki/sonraki hal (toplu stil) diske bir kez yazilir, yuklenince yine paylasilir', () => {
  const A = scene();
  const layer = A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const ring = [];
  for (let i = 0; i < 400; i++) ring.push([30 + Math.cos(i / 64) * 2, 30 + Math.sin(i / 64) * 2]);
  ring.push(ring[0]);
  const poly = { type: 'Polygon', coordinates: [ring] };
  const p = A.act('item:create', { item: { type: 'polygon', layerId: layer.id, title: 'Bölge', geometry: poly } }).data.item;
  A.act('items:bulkUpdate', { ids: [p.id], patch: { style: { color: '#123456' } } });
  A.save();
  const doc = JSON.parse(A.store.files.get(A.s.id));
  const last = doc.queues[0].undo[doc.queues[0].undo.length - 1];
  const e = last.ents.find((x) => x.coll === 'items');
  assert.ok(e.before.geometry, 'onceki halde sekil var');
  assert.equal(e.after.geometry, undefined, 'sonraki halde sekil tekrar yazilmadi');
  assert.ok(e.same.includes('geometry'));
  const B = restart(A);
  B.info();
  const color = B.itemOf(p.id).style.color;
  B.hist('undo');
  assert.notEqual(B.itemOf(p.id).style.color, color, 'stil geri alindi');
  const undone = B.itemOf(p.id);
  B.hist('redo');
  const it = B.itemOf(p.id);
  assert.equal(it.style.color, color);
  assert.equal(it.geometry.coordinates[0].length, 401, 'sekil paylasilan halden geri kuruldu');
  assert.equal(it.geometry, undone.geometry, 'yuklenen onceki ve sonraki hal sekli paylasir');
  // metin: sekil bir kez (401 nokta, her biri en az 10 karakter)
  const text = A.store.files.get(A.s.id);
  const one = JSON.stringify(poly.coordinates).length;
  assert.ok(text.length < one * 2.5, `${text.length} < ${one * 2.5}`);
});

test('kalici: birlesen yazim dosyaya son haliyle gider (adim onbellegi tazelenir)', () => {
  const A = scene();
  const layer = A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const a = A.act('item:create', { item: { type: 'marker', layerId: layer.id, title: 'A', geometry: pt() } }).data.item;
  const t0 = A.tick();
  A.act('item:update', { id: a.id, patch: { title: 'AB' } }, { at: t0 });
  A.save();
  A.act('item:update', { id: a.id, patch: { title: 'ABC' } }, { at: t0 + 200 });
  assert.equal(A.info().undo, 3, 'ikinci yazim birlesti');
  A.save();
  const doc = JSON.parse(A.store.files.get(A.s.id));
  const top = doc.queues[0].undo[2];
  assert.equal(top.ents[0].after.title, 'ABC', 'dosyada birlesmis son hal');
  // geri alma da ayni adimi degistirir (ileri alma sirasina gecer): dosya yeniden yazilir
  A.hist('undo');
  A.save();
  const doc2 = JSON.parse(A.store.files.get(A.s.id));
  assert.equal(doc2.queues[0].redo.length, 1);
  assert.equal(doc2.queues[0].undo.length, 2);
});

// ---------------------------------------------------------------- 2. veri klasoru (server/db.js)

function sessionDoc(id) {
  const admin = makeProfile({ username: 'masa', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Klasör', admin });
  s.id = id;
  return s;
}

test('veri klasoru: gecmis history/<id>.json olarak kayitla birlikte yazilir; arsiv ve geri getirme tasir, cop da tasir', async () => {
  const dir = tmp('db');
  try {
    const db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    let text = '{"v":1,"sid":"s_klasor0001","queues":[]}';
    let done = 0;
    db.onHistoryDump((s) => (text === null ? null : { text, done: () => { done++; } }));
    const s = db.add(sessionDoc('s_klasor0001'));
    const hf = path.join(dir, 'history', `${s.id}.json`);
    await kosulBekle(() => fs.existsSync(hf), { ne: 'gecmis dosyasi' });
    assert.equal(fs.readFileSync(hf, 'utf8'), text);
    assert.ok(done >= 1);
    assert.deepEqual(db.readHistory(s.id), JSON.parse(text));
    // degismeyen gecmis: yazilmaz (dosyanin zamani ayni kalir)
    text = null;
    const m0 = fs.statSync(hf).mtimeMs;
    db.save(s.id);
    await db.flush();
    assert.equal(fs.statSync(hf).mtimeMs, m0);
    // bos gecmis: dosya kalkar
    text = '';
    db.save(s.id);
    await db.flush();
    assert.equal(fs.existsSync(hf), false);
    assert.equal(db.readHistory(s.id), null);
    text = '{"v":1,"sid":"s_klasor0001","queues":[],"n":2}';
    db.save(s.id);
    await db.flush();
    assert.equal(fs.existsSync(hf), true);
    // arsiv: archive/<id>/history.json
    await db.archive(s.id);
    assert.equal(fs.existsSync(hf), false);
    const ah = path.join(dir, 'archive', s.id, 'history.json');
    assert.equal(fs.readFileSync(ah, 'utf8'), text);
    // geri getirme: yerine doner
    const back = db.readArchived(s.id);
    await db.restoreArchived(s.id, back);
    assert.equal(fs.existsSync(ah), false);
    assert.equal(fs.readFileSync(hf, 'utf8'), text);
    // cop: trash/<id>-<zaman>/history.json
    const moved = await db.trash(s.id);
    assert.equal(fs.existsSync(hf), false);
    assert.equal(fs.readFileSync(path.join(dir, moved.dir, 'history.json'), 'utf8'), text);
    await db.flush({ final: true });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('veri klasoru: ayristirilamayan gecmis dosyasi kenara alinir, iki dilli satir; komite acilir', async () => {
  const dir = tmp('bozuk');
  const warns = [];
  const ow = console.warn;
  console.warn = (...a) => warns.push(a.join(' '));
  try {
    const db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    const s = db.add(sessionDoc('s_bozukgec01'));
    await db.flush();
    fs.mkdirSync(path.join(dir, 'history'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'history', `${s.id}.json`), '{bozuk');
    assert.equal(db.readHistory(s.id), null);
    assert.ok(warns.some((w) => /geri alma geçmişi/.test(w) && /undo history/.test(w)), warns.join('\n'));
    const names = fs.readdirSync(path.join(dir, 'history'));
    assert.ok(names.some((n) => n.startsWith(`${s.id}.json.bozuk-`)), names.join(','));
    assert.equal(fs.existsSync(path.join(dir, 'history', `${s.id}.json`)), false);
    assert.ok(db.get(s.id), 'komite acik');
    await db.flush({ final: true });
  } finally {
    console.warn = ow;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('veri klasoru: oturum dosyasi bozulup kopyadan kurulursa eski gecmis silinir (yedege donus gibi)', async () => {
  const dir = tmp('kurtar');
  const oe = console.error;
  const ow = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    let db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    const s = db.add(sessionDoc('s_kurtarma01'));
    await db.flush({ final: true });
    const file = path.join(dir, 'sessions', `${s.id}.json`);
    fs.copyFileSync(file, `${file}.bak`);
    fs.writeFileSync(file, '{bozuk');
    const hf = path.join(dir, 'history', `${s.id}.json`);
    fs.mkdirSync(path.dirname(hf), { recursive: true });
    fs.writeFileSync(hf, JSON.stringify({ v: 1, sid: s.id, queues: [] }));
    db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    assert.ok(db.get(s.id), 'kopyadan kuruldu');
    assert.ok(db.recovery(s.id));
    assert.equal(fs.existsSync(hf), false, 'eski gecmis kalkti');
    await db.flush({ final: true });
    // ikinci yol: .bak yok, otomatik yedekten kurulur
    const backups = createBackups({ dataDir: dir, db, intervalMs: 0 });
    assert.ok(await backups.backupSession(db.get(s.id), { force: true }));
    fs.writeFileSync(file, '{bozuk');
    fs.rmSync(`${file}.bak`, { force: true });
    fs.writeFileSync(hf, JSON.stringify({ v: 1, sid: s.id, queues: [] }));
    db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    assert.ok(db.get(s.id), 'yedekten kuruldu');
    assert.ok(db.recovery(s.id));
    assert.equal(fs.existsSync(hf), false, 'yedekten kurulunca da eski gecmis kalkti');
    await db.flush({ final: true });
  } finally {
    console.error = oe;
    console.warn = ow;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- 3. canli: ayni veri klasoruyle iki kez acilan sunucu

async function liveServer(dataDir, extra = {}) {
  const { io: ioc } = await import('socket.io-client');
  const { startServer } = await import('../../server/index.js');
  const srv = await startServer({ port: 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, ...extra });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const post = async (url, body) => {
    const res = await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json();
    assert.ok(res.ok, `${url}: ${data.error}`);
    return data;
  };
  const connect = (token, tab) => new Promise((resolve, reject) => {
    const auth = tab ? { token, tab } : { token };
    const sock = ioc(base, { auth, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
    const c = { sock, msgs: [] };
    sock.onAny((event, data) => c.msgs.push({ event, data }));
    c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
    c.ok = async (kind, payload) => {
      const r = await c.op(kind, payload);
      assert.equal(r.ok, true, `${kind}: ${r.error}`);
      return r;
    };
    c.history = () => { const h = c.msgs.filter((m) => m.event === 'history'); return h.length ? h[h.length - 1].data : null; };
    sock.once('state', () => resolve(c));
    sock.once('connect_error', reject);
    socks.push(sock);
  });
  let closed = null;
  const close = async () => {
    for (const x of socks) x.close();
    if (!closed) closed = srv.close();
    return closed;
  };
  return { srv, base, post, connect, close };
}

test('canli: sunucu kapanip ayni veri klasoruyle acilinca Ctrl+Z ve ileri alma kaldigi yerden calisir; delegeye gecmis gitmez', async () => {
  const dataDir = tmp('canli');
  let L = null;
  try {
    L = await liveServer(dataDir);
    const created = await L.post('/api/sessions', { name: 'Kalıcı canlı', adminUsername: 'masa', adminPassword: 'v19-sifre-123' });
    let admin = await L.connect(created.token, TAB);
    const open = (await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).data.layer;
    await admin.ok('profile:create', { username: 'delege', password: 'v19-sifre-456', role: 'delegate' });
    const a = (await admin.ok('item:create', { item: { type: 'marker', layerId: open.id, title: 'A Ordusu', geometry: pt(35.5, 33.9) } })).data.item;
    const mv = await admin.ok('item:update', { id: a.id, patch: { geometry: pt(36, 34) } });
    assert.equal(mv.history.undo, 3);
    const closed = await L.close();
    assert.equal(closed.unsaved, 0);
    const hf = path.join(dataDir, 'history', `${created.sessionId}.json`);
    assert.ok(fs.existsSync(hf), 'gecmis dosyasi kapanista yazildi');

    // ikinci acilis
    L = await liveServer(dataDir);
    const logged = await L.post('/api/login', { code: created.code, username: 'masa', password: 'v19-sifre-123' });
    admin = await L.connect(logged.token, TAB);
    await kosulBekle(() => admin.history(), { ne: 'history olayi' });
    assert.equal(admin.history().undo, 3, 'sira geri geldi');
    assert.equal(admin.history().undoStep.hint, 'move');
    const dl = await L.post('/api/login', { code: created.code, username: 'delege', password: 'v19-sifre-456' });
    const delegate = await L.connect(dl.token, TAB2);
    const u = await admin.ok('history:undo');
    assert.equal(u.data.history.applied, 1);
    assert.equal(u.history.redo, 1);
    await bariyer(delegate);
    const up = delegate.msgs.filter((m) => m.event === 'patch').flatMap((m) => (m.data.items && m.data.items.upsert) || []);
    assert.deepEqual(up.find((x) => x.id === a.id).geometry.coordinates, [35.5, 33.9], 'delege eski yeri gordu');
    assert.equal(delegate.msgs.filter((m) => m.event === 'history').length, 0, 'delegeye history olayi yok');
    assert.equal(JSON.stringify(delegate.msgs).includes(TAB), false, 'sekme anahtari delegeye gitmez');
    // gecmis dosyasi HTTP'den okunamaz
    for (const p of [`/history/${created.sessionId}.json`, `/data/../history/${created.sessionId}.json`]) {
      const r = await fetch(L.base + p);
      assert.equal(r.status, 404, p);
    }
    // proje dosyasi gecmisi tasimaz
    const ex = await fetch(`${L.base}/api/sessions/${created.sessionId}/export`, { headers: { Authorization: `Bearer ${logged.token}` } });
    assert.equal(ex.status, 200);
    const body = await ex.text();
    assert.equal(body.includes(TAB), false, 'sekme anahtari proje dosyasinda yok');
    assert.equal(/"undo"\s*:\s*\[/.test(body), false, 'geri alma sirasi proje dosyasinda yok');
    await L.close();

    // ucuncu acilis, tarayici da kapanmis (yeni sekme anahtari): ayni hesabin sirasi devralinir, ileri alma calisir
    L = await liveServer(dataDir);
    const again = await L.post('/api/login', { code: created.code, username: 'masa', password: 'v19-sifre-123' });
    admin = await L.connect(again.token, TAB3);
    await kosulBekle(() => admin.history(), { ne: 'history olayi' });
    assert.equal(admin.history().undo, 2);
    assert.equal(admin.history().redo, 1);
    const r = await admin.ok('history:redo');
    assert.equal(r.data.history.applied, 1);
  } finally {
    if (L) await L.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('canli: gecmis kayit zamanlamasina uyar (her hamlede yazilmaz); bozuk gecmis dosyasi komitenin acilmasini engellemez', async () => {
  const dataDir = tmp('zaman');
  const warns = [];
  const ow = console.warn;
  let L = null;
  try {
    L = await liveServer(dataDir, { dbOptions: { saveDelayMs: 60_000 } });
    const created = await L.post('/api/sessions', { name: 'Zamanlama', adminUsername: 'masa', adminPassword: 'v19-sifre-123' });
    const admin = await L.connect(created.token, TAB);
    await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
    await admin.ok('layer:create', { layer: { name: 'İkinci', visibility: { mode: 'public' } } });
    const hf = path.join(dataDir, 'history', `${created.sessionId}.json`);
    await sleep(150);
    assert.equal(fs.existsSync(hf), false, 'kayit beklemesi dolmadan gecmis yazilmadi');
    await L.close();
    assert.ok(fs.existsSync(hf), 'kapanista yazildi');
    fs.writeFileSync(hf, '{"v":1,"sid":"bozuk'); // yarim dosya
    console.warn = (...a) => warns.push(a.join(' '));
    L = await liveServer(dataDir);
    const logged = await L.post('/api/login', { code: created.code, username: 'masa', password: 'v19-sifre-123' });
    const again = await L.connect(logged.token, TAB);
    await kosulBekle(() => again.history(), { ne: 'history olayi' });
    assert.equal(again.history().undo, 0, 'bos gecmisle acildi');
    assert.ok(warns.some((w) => /geri alma geçmişi/.test(w) && /undo history/.test(w)), warns.join('\n'));
    // yeni hamle yeni gecmisi baslatir
    const r = await again.ok('layer:create', { layer: { name: 'Üçüncü', visibility: { mode: 'public' } } });
    assert.equal(r.history.undo, 1);
    await L.close();
    assert.equal(JSON.parse(fs.readFileSync(hf, 'utf8')).queues[0].undo.length, 1);
  } finally {
    if (L) await L.close();
    console.warn = ow;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('canli: bostaki komite bellekten cikip yeniden yuklenince de sira kalir (eskiden bosaliyordu)', async () => {
  const dataDir = tmp('bosta');
  const ol = console.log;
  console.log = () => {};
  try {
    const L = await liveServer(dataDir, { idleUnloadMin: 5 });
    try {
      const created = await L.post('/api/sessions', { name: 'Boşta', adminUsername: 'masa', adminPassword: 'v19-sifre-123' });
      const admin = await L.connect(created.token, TAB);
      await admin.ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
      await admin.ok('layer:create', { layer: { name: 'İkinci', visibility: { mode: 'public' } } });
      admin.sock.close();
      // soket kopmasi islenene kadar komite mesgul sayilir ve bosta suresi o "andan" baslar: her denemede saat ileri
      let k = 0;
      await kosulBekle(async () => (await L.srv.db.unloadIdle(Date.now() + 6 * 60_000 * ++k)) === 1, { ne: 'komite bellekten cikti' });
      assert.equal(L.srv.db.isLoaded(created.sessionId), false);
      const again = await L.connect(created.token, TAB);
      await kosulBekle(() => again.history(), { ne: 'history olayi' });
      assert.equal(again.history().undo, 2, 'yeniden yuklenen komitede sira duruyor');
      const u = await again.ok('history:undo');
      assert.equal(u.data.history.applied, 1);
      assert.equal(u.history.undo, 1);
    } finally {
      await L.close();
    }
  } finally {
    console.log = ol;
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('veri klasoru: komitesi olmayan gecmis dosyasi ve yarim kalan gecici dosya acilista kalkar; komitesi olan kalir', async () => {
  const dir = tmp('yetim');
  const ol = console.log;
  console.log = () => {};
  try {
    let db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    const s = db.add(sessionDoc('s_sahipli001'));
    await db.flush({ final: true });
    const hd = path.join(dir, 'history');
    fs.mkdirSync(hd, { recursive: true });
    fs.writeFileSync(path.join(hd, `${s.id}.json`), JSON.stringify({ v: 1, sid: s.id, queues: [] }));
    fs.writeFileSync(path.join(hd, 's_yetimgec01.json'), JSON.stringify({ v: 1, sid: 's_yetimgec01', queues: [] }));
    fs.writeFileSync(path.join(hd, `${s.id}.json.123.abcd.tmp`), 'yarim');
    db = createDb(dir, { saveDelayMs: 10 });
    db.load();
    assert.deepEqual(fs.readdirSync(hd).sort(), [`${s.id}.json`]);
    await db.flush({ final: true });
  } finally {
    console.log = ol;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('kalici: silinen Kriz Masasi hesabinin sirasi dosyaya yazilmaz', () => {
  const A = scene();
  A.act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }, { by: A.admin2, tab: TAB2 });
  A.act('layer:create', { layer: { name: 'İkinci', visibility: { mode: 'public' } } });
  A.act('profile:delete', { id: A.admin2.id });
  A.save();
  const doc = JSON.parse(A.store.files.get(A.s.id));
  assert.deepEqual(doc.queues.map((q) => q.profileId), [A.admin.id]);
});
