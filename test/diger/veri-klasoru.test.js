// Gelistirme plani 5: veri klasorunun OneDrive disina tek seferlik kopyasi (server/data-home.js).
// Yalniz gecici klasorlerle calisir; gercek data/ klasorune hic bakmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { prepareDataHome, localDataDir, MOVED_MARKER, MOVED_NOTE, SOURCE_MARK } from '../../server/data-home.js';
import { acquireDataLock } from '../../server/lock.js';

function tmp() { return fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-veri-')); }

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

// Klasorun dosya agaci ve icerik ozetleri (isaret ve kilit dosyalari haric)
function tree(dir, rel = '', out = {}) {
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (!rel && ['.lock', MOVED_MARKER, MOVED_NOTE, SOURCE_MARK].includes(e.name)) continue;
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { out[`${r}/`] = 'dir'; tree(dir, path.join(rel, e.name), out); } else {
      out[r] = crypto.createHash('sha256').update(fs.readFileSync(path.join(dir, rel, e.name))).digest('hex');
    }
  }
  return out;
}

function fakeLegacy(root) {
  const legacy = path.join(root, 'proje', 'data');
  write(path.join(legacy, 'sessions', 's_abcdef12.json'), JSON.stringify({ id: 's_abcdef12', name: 'Deneme' }));
  write(path.join(legacy, 'snapshots', 's_abcdef12', 'r_1.json'), JSON.stringify({ id: 'r_1', big: 'x'.repeat(3 * 1024 * 1024) }));
  write(path.join(legacy, 'backups', 's_abcdef12', '20261108-101500-000.json'), '{"a":1}');
  write(path.join(legacy, 'archive', 's_old00001', 's_old00001.json'), '{"id":"s_old00001"}');
  fs.mkdirSync(path.join(legacy, 'trash'), { recursive: true });
  return legacy;
}

test('localDataDir: Windows LOCALAPPDATA altinda, Linux XDG ya da ~/.local/share, macOS Application Support (v19)', () => {
  assert.equal(localDataDir({ LOCALAPPDATA: 'C:\\L' }, 'win32', 'C:\\H'), path.join('C:\\L', 'NomosMap', 'data'));
  assert.equal(localDataDir({}, 'win32', 'C:\\H'), null);
  assert.equal(localDataDir({ XDG_DATA_HOME: '/x' }, 'linux', '/h'), path.join('/x', 'zorby-map', 'data'));
  assert.equal(localDataDir({}, 'linux', '/h', () => false), path.join('/h', '.local', 'share', 'zorby-map', 'data'));
  assert.equal(localDataDir({}, 'darwin', '/h', () => false), path.join('/h', 'Library', 'Application Support', 'NomosMap', 'data'));
});

test('eski klasor bir kez kopyalanir, birebir dogrulanir, eski klasor degismeden kalir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'NomosMap', 'data');
    const before = tree(legacy);
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.dir, target);
    assert.equal(r.moved, true);
    assert.deepEqual(tree(target), before, 'kopya eskisiyle ayni');
    assert.deepEqual(tree(legacy), before, 'eski klasor degismedi');
    assert.ok(fs.existsSync(path.join(target, 'trash')), 'bos klasorler de gelir');
    assert.equal(fs.existsSync(path.join(legacy, '.lock')), false, 'kopya kilidi birakildi');
    const marker = JSON.parse(fs.readFileSync(path.join(legacy, MOVED_MARKER), 'utf8'));
    assert.equal(marker.to, target);
    assert.equal(marker.files, 4);
    const note = fs.readFileSync(path.join(legacy, MOVED_NOTE), 'utf8');
    assert.ok(note.includes(target) && note.includes('copied'));
    assert.ok(r.notes.some((l) => l.includes('4 dosya')) && r.notes.some((l) => l.includes('4 files')));
    // Gecici klasor kalmadi, isaret dosyalari yeni yere gecmedi
    assert.deepEqual(fs.readdirSync(path.dirname(target)), ['data']);
    assert.equal(fs.existsSync(path.join(target, MOVED_MARKER)), false);

    // Ikinci acilis: kopya yok, uyari yok
    const r2 = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r2.dir, target);
    assert.equal(r2.moved, false);
    assert.deepEqual(r2.notes, []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('tasimadan sonra eski klasorde degisen komite uyari verir, yeni yer kullanilmaya devam eder', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    let clock = Date.now() - 60000;
    prepareDataHome({ legacyDir: legacy, targetDir: target, now: () => clock });
    const f = path.join(legacy, 'sessions', 's_abcdef12.json');
    fs.writeFileSync(f, '{"id":"s_abcdef12","name":"eski surum yazdi"}');
    clock = Date.now();
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.dir, target);
    assert.equal(r.moved, false);
    assert.ok(r.notes.some((l) => l.includes('older version')), r.notes.join('\n'));
    assert.notEqual(fs.readFileSync(path.join(target, 'sessions', 's_abcdef12.json'), 'utf8'), fs.readFileSync(f, 'utf8'), 'birlestirme yok');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('yeni yerde komite varken tasinmamis eski klasor birlestirilmez', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    write(path.join(target, 'sessions', 's_zzzzzz99.json'), '{"id":"s_zzzzzz99"}');
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.dir, target);
    assert.equal(r.moved, false);
    assert.ok(r.notes.some((l) => l.includes('nothing was merged')));
    assert.equal(fs.existsSync(path.join(target, 'sessions', 's_abcdef12.json')), false);
    assert.equal(fs.existsSync(path.join(legacy, MOVED_MARKER)), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('eski klasor bos ya da yoksa yeni yer kullanilir, kopya yapilmaz', () => {
  const root = tmp();
  try {
    const target = path.join(root, 'local', 'data');
    const r = prepareDataHome({ legacyDir: path.join(root, 'yok'), targetDir: target });
    assert.deepEqual(r, { dir: target, moved: false, notes: [] });
    const legacy = path.join(root, 'bos');
    fs.mkdirSync(path.join(legacy, 'sessions'), { recursive: true });
    write(path.join(legacy, '.lock'), '{}');
    const r2 = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r2.moved, false);
    assert.equal(r2.dir, target);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('yeni yer bos klasor olarak duruyorsa yine tasinir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    fs.mkdirSync(target, { recursive: true });
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.moved, true);
    assert.deepEqual(tree(target), tree(legacy));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('dogrulama tutmazsa eski klasor kullanilir, yarim kopya kalmaz, sonraki acilista yeniden denenir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    const before = tree(legacy);
    const faults = { afterCopy: (staging) => fs.appendFileSync(path.join(staging, 'sessions', 's_abcdef12.json'), ' ') };
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target, faults });
    assert.equal(r.dir, path.resolve(legacy));
    assert.equal(r.moved, false);
    assert.ok(r.notes.some((l) => l.includes('could not be moved')));
    assert.equal(fs.existsSync(target), false);
    assert.deepEqual(fs.readdirSync(path.dirname(target)), [], 'gecici klasor silindi');
    assert.deepEqual(tree(legacy), before);
    assert.equal(fs.existsSync(path.join(legacy, MOVED_MARKER)), false);
    assert.equal(fs.existsSync(path.join(legacy, '.lock')), false);

    const r2 = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r2.moved, true);
    assert.deepEqual(tree(target), before);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('eski klasoru kullanan sunucu calisirken tasima yapilmaz (kilit hatasi)', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    const lock = acquireDataLock(legacy, { heartbeatMs: 60000 });
    try {
      assert.throws(() => prepareDataHome({ legacyDir: legacy, targetDir: target }), (e) => e.code === 'NOMOS_LOCKED');
      assert.equal(fs.existsSync(target), false);
    } finally { lock.release(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('onceki acilistan kalan gecici kopya klasoru silinir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    const leftover = path.join(root, 'local', '.tasiniyor-data-2026-11-08T10-00-00-000Z');
    write(path.join(leftover, 'sessions', 'yarim.json'), '{');
    write(path.join(root, 'local', 'baska-klasor', 'x.txt'), 'dokunma');
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.moved, true);
    assert.equal(fs.existsSync(leftover), false);
    assert.ok(fs.existsSync(path.join(root, 'local', 'baska-klasor', 'x.txt')), 'baska klasore dokunulmaz');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('uctan uca: eski klasorde kurulan komite tasindiktan sonra yeni yerden ayni sifreyle acilir', async () => {
  const { startServer } = await import('../../server/index.js');
  const root = tmp();
  const post = async (base, url, body) => (await fetch(base + url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  try {
    const legacy = path.join(root, 'proje', 'data');
    const target = path.join(root, 'local', 'NomosMap', 'data');
    const a = await startServer({ port: 0, host: '127.0.0.1', dataDir: legacy, quiet: true, backupIntervalMs: 0 });
    let created;
    try {
      created = await post(`http://127.0.0.1:${a.port}`, '/api/sessions', { name: 'Tasima', adminUsername: 'masa', adminPassword: 'gizli123' });
      assert.ok(created.code);
    } finally { await a.close(); }

    const home = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(home.moved, true);
    const b = await startServer({ port: 0, host: '127.0.0.1', dataDir: home.dir, quiet: true, backupIntervalMs: 0 });
    try {
      assert.equal(b.db.dir, path.join(target, 'sessions'));
      const login = await post(`http://127.0.0.1:${b.port}`, '/api/login', { code: created.code, username: 'masa', password: 'gizli123' });
      assert.ok(login.token, JSON.stringify(login));
      assert.equal(b.db.get(created.sessionId).name, 'Tasima');
    } finally { await b.close(); }
    assert.ok(fs.existsSync(path.join(legacy, 'sessions', `${created.sessionId}.json`)), 'eski dosya yerinde');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('yeni yerde yalniz bos klasorler, bayat kilit ve onbellek varsa yer bos sayilir ve tasinir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    fs.mkdirSync(path.join(target, 'sessions'), { recursive: true });
    write(path.join(target, 'icon-cache', 'x.png'), 'onbellek');
    write(path.join(target, '.lock'), JSON.stringify({ pid: 999999999, host: os.hostname(), token: 'eski', startedAt: 1, port: 0 }));
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.moved, true, r.notes.join('\n'));
    assert.deepEqual(tree(target), tree(legacy));
    assert.deepEqual(fs.readdirSync(path.dirname(target)), ['data'], 'kenara alinan eski klasor silindi');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('yeni yeri kullanan sunucu calisirken tasima yapilmaz (kilit hatasi)', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    const lock = acquireDataLock(target, { heartbeatMs: 60000 });
    try {
      assert.throws(() => prepareDataHome({ legacyDir: legacy, targetDir: target }), (e) => e.code === 'NOMOS_LOCKED');
      assert.equal(fs.existsSync(path.join(legacy, '.lock')), false, 'eski klasorun kilidi birakildi');
    } finally { lock.release(); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('ad degistirme duserse yeni yer eski haline doner, eski klasor kullanilir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    write(path.join(target, 'terrain-cache', 't.bin'), 'arazi');
    const faults = { beforeRename: () => { throw new Error('benzetilen ad degistirme hatasi'); } };
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target, faults });
    assert.equal(r.dir, path.resolve(legacy));
    assert.equal(r.moved, false);
    assert.equal(fs.readFileSync(path.join(target, 'terrain-cache', 't.bin'), 'utf8'), 'arazi', 'yeni yer geri geldi');
    assert.deepEqual(fs.readdirSync(path.dirname(target)), ['data'], 'gecici klasor kalmadi');
    assert.equal(prepareDataHome({ legacyDir: legacy, targetDir: target }).moved, true, 'sonraki acilista tasinir');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('eski klasore isaret yazilamazsa yeni yerdeki kaynak isareti tasimayi hatirlatir', () => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    fs.mkdirSync(path.join(legacy, MOVED_MARKER)); // dosya yerine klasor: yazim duser
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.moved, true);
    assert.ok(r.notes.some((l) => l.includes('could not write the moved note')));
    assert.ok(fs.existsSync(path.join(target, SOURCE_MARK)));
    const r2 = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r2.dir, target);
    assert.deepEqual(r2.notes, [], 'yanlis "tasinmamis komite" uyarisi yok');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('baglantili klasor (junction/symlink) gercek icerigiyle kopyalanir; kirik bag tasimayi durdurur', (t) => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const elsewhere = path.join(root, 'baska');
    write(path.join(elsewhere, 's_link0001.json'), '{"id":"s_link0001"}');
    try { fs.symlinkSync(elsewhere, path.join(legacy, 'archive', 'baglanti'), 'junction'); } catch (e) { t.skip(`bag olusturulamadi: ${e.code}`); return; }
    const target = path.join(root, 'local', 'data');
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.moved, true, r.notes.join('\n'));
    assert.equal(fs.readFileSync(path.join(target, 'archive', 'baglanti', 's_link0001.json'), 'utf8'), '{"id":"s_link0001"}');
    assert.equal(fs.lstatSync(path.join(target, 'archive', 'baglanti')).isSymbolicLink(), false, 'kopya gercek klasor');

    // Kirik bag: hedefi silinmis
    const legacy2 = fakeLegacy(path.join(root, 'iki'));
    const gone = path.join(root, 'silinecek');
    fs.mkdirSync(gone);
    fs.symlinkSync(gone, path.join(legacy2, 'archive', 'kirik'), 'junction');
    fs.rmSync(gone, { recursive: true });
    const target2 = path.join(root, 'local2', 'data');
    const r2 = prepareDataHome({ legacyDir: legacy2, targetDir: target2 });
    assert.equal(r2.moved, false);
    assert.equal(r2.dir, path.resolve(legacy2));
    assert.ok(r2.notes.some((l) => l.includes('could not be moved')), r2.notes.join('\n'));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('tasimadan sonra eski klasor okunamazsa yeni yerle devam edilir', (t) => {
  const root = tmp();
  try {
    const legacy = fakeLegacy(root);
    const target = path.join(root, 'local', 'data');
    assert.equal(prepareDataHome({ legacyDir: legacy, targetDir: target }).moved, true);
    // Eski klasorde kirik bag: listeleme hata verir (okunamayan klasor benzetimi)
    const gone = path.join(root, 'silinecek');
    fs.mkdirSync(gone);
    // ad ilk listelensin diye 0 ile baslar (dosya bulununca tarama durur)
    try { fs.symlinkSync(gone, path.join(legacy, '0kirik'), 'junction'); } catch (e) { t.skip(`bag olusturulamadi: ${e.code}`); return; }
    fs.rmSync(gone, { recursive: true });
    const r = prepareDataHome({ legacyDir: legacy, targetDir: target });
    assert.equal(r.dir, target);
    assert.equal(r.moved, false);
    assert.ok(r.notes.some((l) => l.includes('continuing with the new folder')), r.notes.join('\n'));
    assert.ok(!r.notes.some((l) => l.includes('could not be moved')));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
