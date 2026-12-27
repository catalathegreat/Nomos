// SPEC-v7 1 ve 2: kriz turlari ayri dosyada (disk duzeni, goc ve yarida kesilmesi, yedek, proje dosyasi) ve oturum
// arsivleme / geri getirme / silme. Kurgusal Model BM kriz oyunu: savas verisi oyun dengesidir.
// Her sunucu os.tmpdir() altinda gecici veri klasoruyle 127.0.0.1'de acilir; kullanicinin data/ klasorune dokunulmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { createDb } from '../../server/db.js';
import { createBackups } from '../../server/backup.js';
import { createRoundStore, roundHeader, ROUND_FORMAT } from '../../server/snapshots.js';
import { applyOp, newSessionData, makeProfile, upgradeSession, SNAPSHOT_MAX } from '../../server/ops.js';
import { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } from '../../server/routes.js';
import { hashPassword } from '../../server/auth.js';
import { kosulBekle } from '../yardimcilar/bekle.js';
import { mainAll } from '../yardimcilar/main-kaynak.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
// Komite kapaninca her soket "kicked" alir ve kopar (sabit bekleme yerine, plan 19)
const kapandi = (...clients) => kosulBekle(
  () => clients.every((c) => c.disconnected && c.events('kicked').length > 0),
  { ne: 'kicked ve kopma' },
);
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });
const tmpDir = (p = 'nomos-v7tur-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
const PASS = 'gizli123';
const CODE = 'ESKKMT';

// Turun geri yuklemede oturuma koydugu alanlar: iki taraf bunlarla karsilastirilir
const contentOf = (s) => JSON.stringify({
  layers: s.layers, items: s.items, countries: s.countries, palette: s.palette, factions: s.factions,
  relations: s.relations, unitTypes: s.unitTypes, balance: s.balance, battles: s.battles,
});

// Sahte motor (v6 testleriyle ayni bicim): her satir yarisini kaybeder
function fakeSimulate(input) {
  const from = input.sides[0].units[0].itemId;
  const to = input.sides[1].units[0].itemId;
  return {
    id: 'b_motordenid', seed: input.seed, rounds: input.rounds, conditions: input.conditions,
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, factions: [],
      units: side.units.map((u) => ({
        itemId: u.itemId, title: u.title, ammoAfter: 60, veteranGain: true,
        lines: u.lines.map((l) => {
          const lost = Math.floor(l.count / 2);
          return { typeId: l.typeId, name: 'x', category: 'tank', before: l.count, after: l.count - lost, lost, damaged: 0 };
        }),
      })),
    })),
    summary: { winner: 'A', text: 'Sonuç', textEn: 'Result' },
    notes: [], roundsLog: [{ round: 1, events: [{ tr: 'Tur olayı', en: 'Round event' }] }],
    replay: { rounds: [{ shots: [{ from, to, fx: 'shell', power: 5 }] }], ends: [] },
    applied: false,
  };
}

// Eski bicimde (SPEC-v7 oncesi) gercekci bir oturum: turlarin icerigi session.snapshots[i].data icinde.
// 30 tur boyunca ogeler eklenir, tasinir, silinir; ulkeler, renk etiketleri, faction'lar, birlik turleri, catisma raporu
// ve denge ayari degisir; bir tur SPEC-v5 oncesi bicimde (palet ve savas verisi yok), bir tur "Geri yükleme öncesi".
async function legacySession(rounds = 30) {
  const passHash = await hashPassword(PASS);
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash });
  const s = newSessionData({ name: 'Eski Komite', nameEn: 'Old Committee', admin });
  s.code = CODE;
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash });
  s.profiles.push(d);
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const hidden = run('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
  const tag = run('palette:create', { entry: { name: 'Cephe', color: '#ff8800' } }).data;
  const fa = run('faction:create', { faction: { name: 'Mavi Ordu' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl Ordu' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const tank = run('unitType:create', { unitType: { name: 'Tank', category: 'tank', scores: { armor: 70 } } }).data.unitType;
  const inf = run('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType;
  const made = [];
  const countries = ['SYR', 'LBN', 'TUR', 'IRQ', 'JOR'];
  for (let i = 0; i < rounds; i++) {
    const it = run('item:create', {
      item: {
        type: 'marker', layerId: i % 4 === 3 ? hidden.id : open.id, title: `Birlik ${i}`, description: 'x'.repeat(200 + i),
        factionId: i % 2 ? fa.id : fb.id, forces: [{ typeId: tank.id, count: 10 + i }, { typeId: inf.id, count: 100 + i }],
        geometry: pt(35.4 + i * 0.01, 33.8 + (i % 5) * 0.01),
      },
    }).data.item;
    made.push(it);
    if (i % 3 === 0) run('country:update', { code: countries[i % 5], patch: { name: `Ülke ${i}`, visibility: { mode: 'public' } } });
    const alive = (x) => x && s.items.some((y) => y.id === x.id);
    if (i % 4 === 1 && alive(made[i - 1])) run('item:update', { id: made[i - 1].id, patch: { geometry: pt(36 + i * 0.01, 34) } });
    if (i % 7 === 6 && alive(made[i - 2])) run('item:delete', { id: made[i - 2].id });
    if (i === 10 && tag && tag.entry) run('item:update', { id: it.id, patch: { style: { paletteId: tag.entry.id } } });
    if (i === 12) run('session:balance', { patch: { lossRate: 1.4, trench: 0.3 } });
    if (i === 15) {
      // catisma raporu (motor sahte); motor sozlesmesi degisirse tur yine catismasiz uretilir
      try {
        const blue = made.find((x) => x.factionId === fa.id && s.items.some((y) => y.id === x.id));
        const red = made.find((x) => x.factionId === fb.id && s.items.some((y) => y.id === x.id));
        run('battle:simulate', { sideA: [blue.id], sideB: [red.id] }, { simulate: fakeSimulate });
      } catch { /* catismasiz devam */ }
    }
    run('snapshot:create', { name: `Tur ${i + 1} sonu`, nameEn: i % 2 ? `End of round ${i + 1}` : '' });
    if (i === 20) run('snapshot:restore', { id: s.snapshots[18].id }); // eski surumde "Geri yükleme öncesi" turu
  }
  // SPEC-v5 oncesi tur: palet ve savas verisi yok
  const v1 = s.snapshots[1].data;
  for (const k of ['palette', 'factions', 'relations', 'unitTypes', 'battles', 'balance']) delete v1[k];
  // Eski surum dosyasinda auto alani yoktu
  for (const n of s.snapshots) delete n.auto;
  return { s, admin, d };
}

// Eski bicimdeki oturumu veri klasorune yazar; dosya metnini doner
function writeLegacy(dataDir, s) {
  fs.mkdirSync(path.join(dataDir, 'sessions'), { recursive: true });
  const text = JSON.stringify(s);
  fs.writeFileSync(path.join(dataDir, 'sessions', `${s.id}.json`), text);
  return text;
}

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmpDir();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base,
    srv,
    dataDir,
    async http(method, url, body, token) {
      const headers = { Accept: 'application/json' };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (token) headers.Authorization = `Bearer ${token}`;
      const res = await fetch(base + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    async login(code, username = 'masa', password = PASS) {
      const r = await api.http('POST', '/api/login', { code, username, password });
      assert.equal(r.status, 200, JSON.stringify(r.data));
      return r.data.token;
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { zt: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        const c = { sock, msgs: [], disconnected: false };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        sock.on('disconnect', () => { c.disconnected = true; });
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.events = (name) => c.msgs.filter((m) => m.event === name).map((m) => m.data);
        sock.once('state', () => resolve(c));
        sock.once('connect_error', reject);
        socks.push(sock);
      });
    },
  };
  try {
    await fn(api);
  } finally {
    for (const s of socks) s.disconnect();
    await srv.close();
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

const roundFiles = (dataDir, sid) => {
  try { return fs.readdirSync(path.join(dataDir, 'snapshots', sid)).filter((n) => n.endsWith('.json')).sort(); } catch { return []; }
};
const migrationBackups = (dataDir, sid) => {
  try { return fs.readdirSync(path.join(dataDir, 'migration-backup')).filter((n) => n.startsWith(`${sid}-`)); } catch { return []; }
};
const sessionFileOf = (dataDir, sid) => path.join(dataDir, 'sessions', `${sid}.json`);
const quietWarn = async (fn) => {
  const orig = console.warn;
  const lines = [];
  console.warn = (...a) => lines.push(a.join(' '));
  try { return { result: await fn(), lines }; } finally { console.warn = orig; }
};

// Eski bicimdeki oturumdan beklenen sonuc: ayni dosyadan saf applyOp ile sirayla geri yukleme
function expectedAfterRestores(text, ids) {
  const s = upgradeSession(JSON.parse(text), () => {});
  const admin = s.profiles.find((p) => p.role === 'admin');
  return ids.map((id) => {
    applyOp(s, admin, { kind: 'snapshot:restore', id });
    return contentOf(s);
  });
}

// ---------------------------------------------------------------- disk duzeni

test('v7-1.1: roundHeader icerik tasimaz; tur deposu atomik yazar, yol disina cikmaz, baska oturumun dosyasini okumaz', async () => {
  const dir = tmpDir();
  try {
    const store = createRoundStore(dir);
    const round = { id: 'n_abcdefgh1234', name: 'Tur', nameEn: 'Round', createdAt: 5, by: 'p_x', data: { items: [{ id: 'i_1' }, { id: 'i_2' }], layers: [] } };
    const { bytes } = await store.write('s_oturum123456', round);
    const file = path.join(dir, 'snapshots', 's_oturum123456', 'n_abcdefgh1234.json');
    assert.equal(fs.statSync(file).size, bytes);
    const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(doc.format, ROUND_FORMAT);
    assert.equal(doc.sessionId, 's_oturum123456');
    const h = roundHeader(round, bytes);
    assert.deepEqual(Object.keys(h).sort(), ['by', 'bytes', 'createdAt', 'id', 'itemCount', 'name', 'nameEn']);
    assert.equal(h.itemCount, 2);
    assert.equal(roundHeader({ ...round, name: 'Geri yükleme öncesi (1)' }, 1).auto, true);
    assert.deepEqual((await store.read('s_oturum123456', round.id)).data, round.data);
    assert.equal(await store.read('s_baskaoturum12', round.id), null, 'baska oturumun klasorunde yok');
    fs.mkdirSync(path.join(dir, 'snapshots', 's_baskaoturum12'));
    fs.copyFileSync(file, path.join(dir, 'snapshots', 's_baskaoturum12', 'n_abcdefgh1234.json'));
    assert.equal(await store.read('s_baskaoturum12', round.id), null, 'belgedeki oturum kimligi tutmali');
    for (const bad of ['../../x', 'n_../../a', '', 5]) {
      assert.equal(await store.read('s_oturum123456', bad), null);
      await assert.rejects(store.write('s_oturum123456', { ...round, id: bad }));
    }
    await assert.rejects(store.write('../s_x', round));
    assert.equal(fs.readdirSync(path.join(dir, 'snapshots', 's_oturum123456')).some((n) => n.endsWith('.tmp')), false);
    assert.deepEqual([...await store.existing('s_oturum123456')], ['n_abcdefgh1234']);
    assert.equal(await store.remove('s_oturum123456', round.id), true);
    assert.equal(await store.read('s_oturum123456', round.id), null);
    // kilit baska sunucudaysa yazilmaz
    const locked = createRoundStore(dir, { canWrite: () => false });
    await assert.rejects(locked.write('s_oturum123456', round), (e) => /yazılamaz/.test(e.message) && /cannot be written/.test(e.messageEn));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('v7-1.2: socket uzerinden tur olustur / adlandir / geri yukle / sil: icerik dosyada, oturumda yalniz baslik', async () => {
  await withServer({}, async (api) => {
    const created = await api.http('POST', '/api/sessions', { name: 'Yeni', adminUsername: 'masa', adminPassword: PASS });
    const sid = created.data.sessionId;
    const A = await api.connect(created.data.token);
    await A.opOk('profile:create', { username: 'delege', password: PASS, role: 'delegate', displayName: 'Delege' });
    const D = await api.connect(await api.login(created.data.code, 'delege'));
    const layer = (await A.opOk('layer:create', { layer: { name: 'L', visibility: { mode: 'public' } } })).layer;
    const it = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'İLK', geometry: pt() } })).item;
    const snap = (await A.opOk('snapshot:create', { name: 'Tur 1' })).snapshot;
    const s = api.srv.db.get(sid);
    const head = s.snapshots.find((n) => n.id === snap.id);
    assert.equal(head.data, undefined, 'icerik oturumda durmamali');
    assert.ok(head.bytes > 0);
    assert.equal(head.itemCount, 1);
    assert.deepEqual(roundFiles(api.dataDir, sid), [`${snap.id}.json`]);
    await api.srv.db.flush();
    const onDisk = JSON.parse(fs.readFileSync(sessionFileOf(api.dataDir, sid), 'utf8'));
    assert.ok(onDisk.snapshots.every((n) => !('data' in n)), 'oturum dosyasinda tur icerigi yok');

    // delege hicbir tur islemi yapamaz, diske dosya da yazdiramaz
    for (const kind of ['snapshot:list', 'snapshot:create', 'snapshot:restore', 'snapshot:delete', 'session:archive', 'session:delete']) {
      const r = await D.op(kind, { id: snap.id, name: 'x', confirm: 'Yeni' });
      assert.equal(r.ok, false, kind);
      assert.ok(r.error && r.errorEn && r.error !== r.errorEn, kind);
    }
    assert.equal(roundFiles(api.dataDir, sid).length, 1);

    await A.opOk('item:update', { id: it.id, patch: { title: 'DEĞİŞTİ' } });
    await A.opOk('snapshot:update', { id: snap.id, patch: { name: 'Tur 1 sonu', nameEn: 'End of round 1' } });
    const fileDoc = JSON.parse(fs.readFileSync(path.join(api.dataDir, 'snapshots', sid, `${snap.id}.json`), 'utf8'));
    assert.deepEqual([fileDoc.name, fileDoc.nameEn], ['Tur 1 sonu', 'End of round 1'], 'ad dosyada da degisir');
    await A.opOk('snapshot:restore', { id: snap.id });
    assert.equal(s.items.find((x) => x.id === it.id).title, 'İLK');
    const list = (await A.opOk('snapshot:list')).snapshots;
    assert.equal(list.length, 2);
    const auto = list.find((n) => n.auto);
    assert.ok(auto && auto.name.startsWith('Geri yükleme öncesi'));
    assert.equal(list.some((n) => n.missing), false);
    assert.equal(roundFiles(api.dataDir, sid).length, 2, 'otomatik tur da dosyada');
    // otomatik tur geri yuklenince degisiklik geri gelir
    await A.opOk('snapshot:restore', { id: auto.id });
    assert.equal(s.items.find((x) => x.id === it.id).title, 'DEĞİŞTİ');

    // dosyasi silinen ya da bozulan tur: iki dilli hata, durum degismez, otomatik tur alinmaz
    fs.unlinkSync(path.join(api.dataDir, 'snapshots', sid, `${snap.id}.json`));
    const rev = s.rev;
    const count = s.snapshots.length;
    const miss = await A.op('snapshot:restore', { id: snap.id });
    assert.equal(miss.ok, false);
    assert.match(miss.error, /dosyası yok/);
    assert.match(miss.errorEn, /file is missing/);
    assert.equal(s.rev, rev);
    assert.equal(s.snapshots.length, count);
    assert.equal(roundFiles(api.dataDir, sid).length, count - 1, 'hata durumunda yeni dosya kalmamali');
    const listed = (await A.opOk('snapshot:list')).snapshots;
    assert.equal(listed.find((n) => n.id === snap.id).missing, true);
    const another = list.find((n) => n.auto);
    fs.writeFileSync(path.join(api.dataDir, 'snapshots', sid, `${another.id}.json`), '{"bozuk":');
    assert.equal((await A.op('snapshot:restore', { id: another.id })).ok, false);
    assert.equal(s.rev, rev);

    // silme dosyayi da siler (bozuk ve kayip dosyali turlar dahil)
    for (const n of [...s.snapshots]) {
      await A.opOk('snapshot:delete', { id: n.id });
      assert.equal(fs.existsSync(path.join(api.dataDir, 'snapshots', sid, `${n.id}.json`)), false, n.name);
    }
    assert.deepEqual(roundFiles(api.dataDir, sid), []);
    assert.equal(s.snapshots.length, 0);
  });
});

test('v7-1.2: SNAPSHOT_MAX asilinca en eski turun basligi ve dosyasi silinir', async () => {
  await withServer({}, async (api) => {
    const created = await api.http('POST', '/api/sessions', { name: 'Sınır', adminUsername: 'masa', adminPassword: PASS });
    const sid = created.data.sessionId;
    const A = await api.connect(created.data.token);
    const ids = [];
    for (let i = 0; i < SNAPSHOT_MAX + 2; i++) ids.push((await A.opOk('snapshot:create', { name: `T${i}` })).snapshot.id);
    const s = api.srv.db.get(sid);
    assert.equal(s.snapshots.length, SNAPSHOT_MAX);
    assert.deepEqual(s.snapshots.map((n) => n.id), ids.slice(2));
    assert.deepEqual(roundFiles(api.dataDir, sid), ids.slice(2).map((id) => `${id}.json`).sort());
  });
});

// ---------------------------------------------------------------- goc (SPEC-v7 1.4)

test('v7-1.4: 30 turluk eski oturum acilista gocer; geri yuklenen tur eski icerikle birebir ayni; goc tekrar etmez', async () => {
  const dataDir = tmpDir();
  try {
    const { s } = await legacySession(30);
    assert.equal(s.snapshots.length, 31, '30 tur + 1 geri yukleme oncesi');
    const last = s.snapshots[30].data;
    assert.ok(last.items.length > 20 && Object.keys(last.countries).length >= 4 && last.factions.length === 2 && last.palette.length === 1);
    assert.ok(s.snapshots.every((n) => n.data), 'eski bicim: icerik baslikta');
    const text = writeLegacy(dataDir, s);
    const ids = [s.snapshots[0].id, s.snapshots[1].id, s.snapshots[15].id, s.snapshots[21].id, s.snapshots[30].id];
    const expected = expectedAfterRestores(text, ids);

    const { lines } = await quietWarn(() => withServer({ dataDir, keepDir: true }, async (api) => {
      const live = api.srv.db.get(s.id);
      assert.equal(live.snapshots.length, 31);
      assert.ok(live.snapshots.every((n) => !('data' in n) && n.bytes > 0), 'bellekte yalniz baslik');
      assert.equal(roundFiles(dataDir, s.id).length, 31);
      const disk = JSON.parse(fs.readFileSync(sessionFileOf(dataDir, s.id), 'utf8'));
      assert.ok(disk.snapshots.every((n) => !('data' in n)), 'oturum dosyasi basliklarla yeniden yazildi');
      assert.ok(fs.statSync(sessionFileOf(dataDir, s.id)).size < text.length / 5, 'oturum dosyasi kuculdu');
      // migration-backup: eski dosyanin birebir kopyasi
      const mb = migrationBackups(dataDir, s.id);
      assert.equal(mb.length, 1);
      assert.equal(fs.readFileSync(path.join(dataDir, 'migration-backup', mb[0]), 'utf8'), text);
      // her turun dosyasindaki icerik eski icerikle ayni
      for (const old of s.snapshots) {
        const doc = JSON.parse(fs.readFileSync(path.join(dataDir, 'snapshots', s.id, `${old.id}.json`), 'utf8'));
        assert.equal(JSON.stringify(doc.data), JSON.stringify(old.data), old.name);
        assert.equal(doc.name, old.name);
      }
      const autoHead = live.snapshots.find((n) => n.name.startsWith('Geri yükleme öncesi'));
      assert.equal(autoHead.auto, true, 'eski otomatik tur addan taninir');
      // geri yukleme (socket): sonuc saf geri yuklemeyle birebir ayni
      const A = await api.connect(await api.login(CODE));
      for (let i = 0; i < ids.length; i++) {
        await A.opOk('snapshot:restore', { id: ids[i] });
        assert.equal(contentOf(live), expected[i], `geri yukleme ${i}`);
      }
      const list = (await A.opOk('snapshot:list')).snapshots;
      assert.equal(list.length, 31 + ids.length);
      assert.equal(list.some((n) => n.missing), false);
      assert.equal(list.find((n) => n.id === s.snapshots[5].id).itemCount, s.snapshots[5].data.items.length);
    }));
    assert.ok(lines.some((l) => /31 kayıt noktası ayrı dosyalara taşındı/.test(l) && /moved to separate files/.test(l)), lines.join('\n'));

    // ikinci acilis: goc tekrar etmez, migration-backup ikinci kez alinmaz, turlar yine geri yuklenir
    const before = fs.readFileSync(sessionFileOf(dataDir, s.id), 'utf8');
    const second = await quietWarn(() => withServer({ dataDir, keepDir: true }, async (api) => {
      assert.equal(fs.readFileSync(sessionFileOf(dataDir, s.id), 'utf8'), before, 'baslik bicimindeki oturuma dokunulmaz');
      const A = await api.connect(await api.login(CODE));
      await A.opOk('snapshot:restore', { id: s.snapshots[3].id });
      const live = api.srv.db.get(s.id);
      const ref = upgradeSession(JSON.parse(text), () => {});
      applyOp(ref, ref.profiles[0], { kind: 'snapshot:restore', id: s.snapshots[3].id });
      assert.equal(JSON.stringify(live.items), JSON.stringify(ref.items));
    }));
    assert.equal(second.lines.some((l) => /taşındı/.test(l)), false);
    assert.equal(migrationBackups(dataDir, s.id).length, 1);
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v7-1.4: goc yarida kesilirse (tur yazimi, geri okuma, oturum dosyasi) veri kaybi yok; sonraki acilista tamamlanir', async () => {
  const { s } = await legacySession(30);
  for (const scenario of ['roundWrite', 'readBack', 'sessionRewrite']) {
    const dataDir = tmpDir();
    try {
      const text = writeLegacy(dataDir, s);
      let n = 0;
      const faults = {
        roundWrite: scenario === 'roundWrite' ? () => { if (++n === 15) throw new Error('ENOSPC benzetimi'); } : undefined,
        readBack: scenario === 'readBack' ? (sid, id, back) => (++n === 20 ? { ...back, data: { items: [] } } : back) : undefined,
        sessionRewrite: scenario === 'sessionRewrite' ? () => { throw new Error('EIO benzetimi'); } : undefined,
      };
      const { lines } = await quietWarn(() => {
        const db = createDb(dataDir, { faults });
        db.load();
        const live = db.get(s.id);
        assert.ok(live, scenario);
        // oturum eski haliyle kaldi: bellekte icerik var, dosya birebir ayni
        assert.equal(live.snapshots.length, 31, scenario);
        assert.ok(live.snapshots.every((x) => x.data), `${scenario}: bellekte eski bicim`);
        assert.equal(fs.readFileSync(sessionFileOf(dataDir, s.id), 'utf8'), text, `${scenario}: oturum dosyasi degismedi`);
        assert.equal(migrationBackups(dataDir, s.id).length, 1, scenario);
        // eski bicimle calismaya devam: geri yukleme bellekteki icerikle olur
        const admin = live.profiles.find((p) => p.role === 'admin');
        applyOp(live, admin, { kind: 'snapshot:restore', id: s.snapshots[2].id });
        const ref = upgradeSession(JSON.parse(text), () => {});
        applyOp(ref, ref.profiles.find((p) => p.role === 'admin'), { kind: 'snapshot:restore', id: s.snapshots[2].id });
        assert.equal(contentOf(live), contentOf(ref), scenario);
        db.save(s.id);
        return db.flush();
      });
      assert.ok(lines.some((l) => /taşınamadı/.test(l) && /could not be moved/.test(l) && /yeniden denenecek/.test(l)), `${scenario}: ${lines.join('\n')}`);
      // goc dusse de oturum yazilirsa turlarin icerigi kaybolmaz (eski bicimde yazilir)
      const afterFail = JSON.parse(fs.readFileSync(sessionFileOf(dataDir, s.id), 'utf8'));
      assert.equal(afterFail.snapshots.filter((x) => x.data).length, 32, `${scenario}: icerik dosyada duruyor`);
      // yarim kalan yazimdan gecici dosya kalmis olsun: acilis temizler
      fs.mkdirSync(path.join(dataDir, 'snapshots', s.id), { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'snapshots', s.id, `${s.snapshots[0].id}.json.123.ab.tmp`), '{"yarim');

      // ikinci acilis (hata yok): goc tamamlanir, migration-backup yine tek ve ILK dosyanin kopyasi
      await quietWarn(() => {
        const db = createDb(dataDir);
        db.load();
        const live = db.get(s.id);
        assert.ok(live.snapshots.every((x) => !('data' in x)), `${scenario}: goc tamamlandi`);
        assert.equal(live.snapshots.length, 32, `${scenario}: basarisiz denemedeki geri yukleme turu da var`);
        const files = roundFiles(dataDir, s.id);
        assert.equal(files.length, 32);
        assert.equal(fs.readdirSync(path.join(dataDir, 'snapshots', s.id)).some((x) => x.endsWith('.tmp')), false);
        for (const old of s.snapshots) {
          const doc = db.snapshots.readSync(s.id, old.id);
          assert.equal(JSON.stringify(doc.data), JSON.stringify(old.data), `${scenario}: ${old.name}`);
        }
        const mb = migrationBackups(dataDir, s.id);
        assert.equal(mb.length, 1);
        assert.equal(fs.readFileSync(path.join(dataDir, 'migration-backup', mb[0]), 'utf8'), text, 'ilk kopya silinmedi, yenisi alinmadi');
      });
    } finally {
      fs.rmSync(dataDir, { recursive: true, force: true });
    }
  }
});

test('v7-1.4: tur klasoru acilamazsa sunucu yine acilir, eski bicimle calisir; engel kalkinca goc biter', async () => {
  const dataDir = tmpDir();
  try {
    const { s } = await legacySession(30);
    const text = writeLegacy(dataDir, s);
    // snapshots/<id> klasor yerine dosya: mkdir duser (disk hatasi benzetimi)
    fs.mkdirSync(path.join(dataDir, 'snapshots'), { recursive: true });
    fs.writeFileSync(path.join(dataDir, 'snapshots', s.id), 'engel');
    await quietWarn(() => withServer({ dataDir, keepDir: true }, async (api) => {
      const live = api.srv.db.get(s.id);
      assert.ok(live.snapshots.every((n) => n.data));
      const A = await api.connect(await api.login(CODE));
      const list = (await A.opOk('snapshot:list')).snapshots;
      assert.equal(list.length, 31);
      assert.equal(list.some((n) => n.missing), false, 'eski bicimdeki turlar geri yuklenebilir');
      // yeni tur dosyaya yazilamaz: iki dilli hata, durum degismez
      const rev = live.rev;
      const r = await A.op('snapshot:create', { name: 'yeni' });
      assert.equal(r.ok, false);
      assert.match(r.error, /diske yazılamadı/);
      assert.match(r.errorEn, /could not be written/);
      assert.equal(live.rev, rev);
      // eski bicimdeki tur geri yuklenemez cunku otomatik tur da yazilamaz: durum degismez
      assert.equal((await A.op('snapshot:restore', { id: s.snapshots[4].id })).ok, false);
      assert.equal(live.rev, rev);
      await A.opOk('item:create', { item: { type: 'marker', layerId: live.layers[0].id, title: 'yeni öğe', geometry: pt() } });
    }));
    const kept = JSON.parse(fs.readFileSync(sessionFileOf(dataDir, s.id), 'utf8'));
    assert.equal(kept.snapshots.filter((n) => n.data).length, 31, 'kapanista icerik yine oturum dosyasinda');
    assert.ok(kept.items.some((x) => x.title === 'yeni öğe'));
    fs.unlinkSync(path.join(dataDir, 'snapshots', s.id));
    await quietWarn(() => withServer({ dataDir, keepDir: true }, async (api) => {
      const live = api.srv.db.get(s.id);
      assert.ok(live.snapshots.every((n) => !('data' in n)));
      assert.equal(roundFiles(dataDir, s.id).length, 31);
      assert.equal(fs.readFileSync(path.join(dataDir, 'migration-backup', migrationBackups(dataDir, s.id)[0]), 'utf8'), text);
    }));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- yedek (SPEC-v7 1.3)

test('v7-1.3: yedek basliklari tasir, icerigi tasimaz; yedekten kurulan oturumda dosyasi olmayan tur "dosyasi yok"', async () => {
  const dataDir = tmpDir();
  try {
    let sid;
    let kept;
    let lost;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Yedekli', adminUsername: 'masa', adminPassword: PASS });
      sid = created.data.sessionId;
      const A = await api.connect(created.data.token);
      const layer = (await A.opOk('layer:create', { layer: { name: 'L' } })).layer;
      await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'GİZLİ TUR İÇERİĞİ', geometry: pt() } });
      kept = (await A.opOk('snapshot:create', { name: 'Kalan' })).snapshot;
      lost = (await A.opOk('snapshot:create', { name: 'Kaybolan' })).snapshot;
      assert.equal(await api.srv.backups.runOnce(), 1);
      const file = fs.readdirSync(path.join(dataDir, 'backups', sid))[0];
      const raw = fs.readFileSync(path.join(dataDir, 'backups', sid, file), 'utf8');
      const doc = JSON.parse(raw);
      assert.deepEqual(doc.session.snapshots.map((n) => n.id), [kept.id, lost.id]);
      assert.ok(doc.session.snapshots.every((n) => !('data' in n)));
      assert.equal((raw.match(/GİZLİ TUR İÇERİĞİ/g) || []).length, 1, 'icerik yalniz data.items icinde, turdan kopya yok');
    });
    // oturum dosyasi bozulur, bir tur dosyasi da kaybolur
    fs.writeFileSync(sessionFileOf(dataDir, sid), '{bozuk');
    fs.unlinkSync(path.join(dataDir, 'snapshots', sid, `${lost.id}.json`));
    const errs = [];
    const origErr = console.error;
    console.error = (...a) => errs.push(a.join(' '));
    try {
      await quietWarn(() => withServer({ dataDir }, async (api) => {
        const token = await api.login(api.srv.db.get(sid).code);
        const A = await api.connect(token);
        const list = (await A.opOk('snapshot:list')).snapshots;
        assert.deepEqual(list.map((n) => [n.id, !!n.missing]), [[kept.id, false], [lost.id, true]]);
        const r = await A.op('snapshot:restore', { id: lost.id });
        assert.equal(r.ok, false);
        assert.match(r.error, /dosyası yok/);
        await A.opOk('snapshot:restore', { id: kept.id });
        assert.ok(api.srv.db.get(sid).items.some((x) => x.title === 'GİZLİ TUR İÇERİĞİ'));
      }));
    } finally {
      console.error = origErr;
    }
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v7-1.3: createBackups eski bicimdeki (icerikli) turun yalniz basligini yazar', async () => {
  const dir = tmpDir();
  try {
    const { s } = await legacySession(3);
    const bk = createBackups({ dataDir: dir, db: { all: () => [s].values() }, intervalMs: 0 });
    await bk.runOnce();
    const file = fs.readdirSync(path.join(dir, 'backups', s.id))[0];
    const doc = JSON.parse(fs.readFileSync(path.join(dir, 'backups', s.id, file), 'utf8'));
    assert.equal(doc.session.snapshots.length, s.snapshots.length);
    assert.ok(doc.session.snapshots.every((n) => !('data' in n) && n.itemCount >= 0 && n.id));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- proje dosyasi

test('v7-1.3: proje dosyasi gidis-donus: yeni sunucunun disa aktarimi eski bicimde (data ile), ice aktarma dosyaya yazar', async () => {
  const dataDir = tmpDir();
  try {
    const { s } = await legacySession(30);
    const text = writeLegacy(dataDir, s);
    const pick = [s.snapshots[0].id, s.snapshots[1].id, s.snapshots[16].id, s.snapshots[29].id];
    const expected = expectedAfterRestores(text, pick);
    await quietWarn(() => withServer({ dataDir }, async (api) => {
      const token = await api.login(CODE);
      const exp = await api.http('GET', `/api/sessions/${s.id}/export`, undefined, token);
      assert.equal(exp.status, 200);
      const project = exp.data;
      assert.equal(project.format, PROJECT_FORMAT);
      assert.equal(project.version, PROJECT_VERSION);
      assert.equal(project.snapshots.length, 31);
      for (let i = 0; i < 31; i++) {
        assert.equal(project.snapshots[i].id, s.snapshots[i].id);
        assert.equal(JSON.stringify(project.snapshots[i].data), JSON.stringify(s.snapshots[i].data), `tur ${i}`);
      }
      assert.equal(JSON.stringify(project).includes('"tokens"'), false);
      // eski surum ayni dosyayi acabilir: bugunku (eski) ayristirici icerikli turlari alir
      const parsed = sessionFromProject(project);
      assert.equal(parsed.snapshots.filter((n) => n.data).length, 31);

      // delege disa aktaramaz
      const dTok = await api.login(CODE, 'delege');
      assert.equal((await api.http('GET', `/api/sessions/${s.id}/export`, undefined, dTok)).status, 403);

      // yeni bicim -> ice aktarma: turlar dosyaya, oturumda baslik; geri yuklenen tur ayni
      const imp = await api.http('POST', '/api/sessions/import', { project });
      assert.equal(imp.status, 201, JSON.stringify(imp.data));
      const nid = imp.data.sessionId;
      const ns = api.srv.db.get(nid);
      assert.ok(ns.snapshots.every((n) => !('data' in n) && n.bytes > 0));
      assert.equal(roundFiles(api.dataDir, nid).length, 31);
      const A = await api.connect(await api.login(imp.data.code));
      for (let i = 0; i < pick.length; i++) {
        await A.opOk('snapshot:restore', { id: pick[i] });
        assert.equal(contentOf(ns), expected[i], `ice aktarilan geri yukleme ${i}`);
      }

      // eski bicimdeki proje dosyasi (eski sunucunun disa aktardigi: oturum dosyasinin kendisi) aynen yuklenir
      const { tokens, intelSalt, ...rest } = JSON.parse(text);
      const old = { format: PROJECT_FORMAT, version: PROJECT_VERSION, exportedAt: 1, app: 'Nomos', ...rest };
      const imp2 = await api.http('POST', '/api/sessions/import', { project: old });
      assert.equal(imp2.status, 201, JSON.stringify(imp2.data));
      const os2 = api.srv.db.get(imp2.data.sessionId);
      assert.equal(os2.snapshots.length, 31);
      assert.equal(roundFiles(api.dataDir, os2.id).length, 31);
      const B = await api.connect(await api.login(imp2.data.code));
      await B.opOk('snapshot:restore', { id: pick[0] });
      assert.equal(contentOf(os2), expected[0]);
      // ikinci disa aktarim (ice aktarilmis oturumdan) yine ayni icerik
      const exp2 = await api.http('GET', `/api/sessions/${os2.id}/export`, undefined, await api.login(imp2.data.code));
      const back = exp2.data.snapshots.find((n) => n.id === s.snapshots[7].id);
      assert.equal(JSON.stringify(back.data), JSON.stringify(sessionFromProject(old).snapshots[7].data));
    }));
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- arsiv ve silme (SPEC-v7 2)

test('v7-2: arsivle: dosyalar archive/ altina, soketler iki dilli bildirimle kapanir, kod calismaz; geri getirme', async () => {
  const dataDir = tmpDir();
  try {
    let sid;
    let code;
    let snapId;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Arşivlik', nameEn: 'To archive', adminUsername: 'masa', adminPassword: PASS });
      sid = created.data.sessionId;
      code = created.data.code;
      const A = await api.connect(created.data.token);
      await A.opOk('profile:create', { username: 'delege', password: PASS, role: 'delegate', displayName: 'Delege' });
      const D = await api.connect(await api.login(code, 'delege'));
      const layer = (await A.opOk('layer:create', { layer: { name: 'L', visibility: { mode: 'public' } } })).layer;
      await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Arşivdeki öğe', geometry: pt() } });
      snapId = (await A.opOk('snapshot:create', { name: 'Tur' })).snapshot.id;
      // son degisiklik debounce'ta beklerken arsivlenir: o da dosyaya girmeli
      await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Son değişiklik', geometry: pt() } });
      const countBefore = api.srv.db.count();

      // delege arsivleyemez
      assert.equal((await D.op('session:archive')).ok, false);
      const r = await A.opOk('session:archive');
      assert.equal(r.archived, true);
      await kapandi(A, D);
      for (const c of [A, D]) {
        const k = c.events('kicked').pop();
        assert.ok(k, 'kicked olayi');
        assert.match(k.reason, /arşivlendi/);
        assert.match(k.reasonEn, /archived/);
        assert.equal(c.disconnected, true);
      }
      assert.equal(api.srv.db.get(sid), null);
      assert.equal(api.srv.db.count(), countBefore - 1, 'tavana sayilmaz');
      const adir = path.join(dataDir, 'archive', sid);
      assert.ok(fs.existsSync(path.join(adir, `${sid}.json`)));
      assert.ok(fs.existsSync(path.join(adir, 'snapshots', `${snapId}.json`)));
      assert.equal(JSON.parse(fs.readFileSync(path.join(adir, 'meta.json'), 'utf8')).code, code);
      assert.equal(fs.existsSync(sessionFileOf(dataDir, sid)), false);
      assert.equal(fs.existsSync(path.join(dataDir, 'snapshots', sid)), false);
      const archived = JSON.parse(fs.readFileSync(path.join(adir, `${sid}.json`), 'utf8'));
      assert.ok(archived.items.some((x) => x.title === 'Son değişiklik'), 'bekleyen yazim arsive girdi');
      // zamanlanmis yazim kalmissa simdi yapilir ve beklenir
      await api.srv.db.flush();
      assert.equal(fs.existsSync(sessionFileOf(dataDir, sid)), false, 'zamanlanmis yazim dosyayi geri getirmemeli');
      // kod calismaz, eski jeton gecersiz
      assert.equal((await api.http('POST', '/api/login', { code, username: 'masa', password: PASS })).status, 401);
      assert.equal((await api.http('GET', `/api/lookup?code=${code}`)).status, 404);
      await assert.rejects(api.connect(created.data.token));
    });

    // yeniden acilista arsivdeki oturum yuklenmez
    await withServer({ dataDir, keepDir: true }, async (api) => {
      assert.equal(api.srv.db.get(sid), null);
      assert.equal(api.srv.db.count(), 0);
      // yanlis sifre ve delege bilgisi: giris ekraniyla ayni 401
      const bad = await api.http('POST', '/api/sessions/unarchive', { code, username: 'masa', password: 'yanlis123' });
      assert.equal(bad.status, 401);
      assert.ok(bad.data.error && bad.data.errorEn);
      assert.equal((await api.http('POST', '/api/sessions/unarchive', { code, username: 'delege', password: PASS })).status, 401);
      assert.equal((await api.http('POST', '/api/sessions/unarchive', { code: 'YOKYOK', username: 'masa', password: PASS })).status, 401);
      const ok = await api.http('POST', '/api/sessions/unarchive', { code: code.toLowerCase(), username: 'masa', password: PASS });
      assert.equal(ok.status, 200, JSON.stringify(ok.data));
      assert.equal(ok.data.sessionId, sid);
      assert.equal(ok.data.code, code);
      assert.equal(ok.data.profile.role, 'admin');
      assert.ok(ok.data.token);
      assert.equal(fs.existsSync(path.join(dataDir, 'archive', sid)), false, 'arsiv klasoru bosaldi');
      assert.equal((await api.http('GET', `/api/lookup?code=${code}`)).status, 200);
      const A = await api.connect(ok.data.token);
      await A.opOk('snapshot:restore', { id: snapId });
      assert.ok(api.srv.db.get(sid).items.some((x) => x.title === 'Arşivdeki öğe'));
      // ikinci kez geri getirilemez (zaten acik)
      assert.equal((await api.http('POST', '/api/sessions/unarchive', { code, username: 'masa', password: PASS })).status, 401);
      // delege yeniden girebilir
      await api.login(code, 'delege');
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v7-2: ayni anda iki geri getirme istegi: biri gecer, kod ve turlar bozulmaz', async () => {
  const dataDir = tmpDir();
  try {
    let code;
    let sid;
    let snapId;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Yarış', adminUsername: 'masa', adminPassword: PASS });
      code = created.data.code;
      sid = created.data.sessionId;
      const A = await api.connect(created.data.token);
      snapId = (await A.opOk('snapshot:create', { name: 'Tur' })).snapshot.id;
      await A.opOk('session:archive');
    });
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const body = { code, username: 'masa', password: PASS };
      // yaris her seferinde cikmaz: bes tur arsivle ve ayni anda uc kez geri getir
      for (let round = 0; round < 5; round++) {
        const res = await Promise.all([1, 2, 3].map(() => api.http('POST', '/api/sessions/unarchive', body)));
        assert.equal(res.filter((r) => r.status === 200).length, 1, JSON.stringify(res.map((r) => r.status)));
        const s = api.srv.db.get(sid);
        assert.equal(s.code, code, 'katilim kodu degismedi');
        assert.ok(fs.existsSync(path.join(dataDir, 'snapshots', sid, `${snapId}.json`)), 'tur dosyasi yerinde');
        const login = await api.http('POST', '/api/login', body);
        assert.equal(login.status, 200);
        if (round < 4) {
          const A = await api.connect(login.data.token);
          await A.opOk('session:archive');
          await kapandi(A);
        }
      }
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v7-1: yedekten kurulan oturum diskteki tur dosyalarini listeye geri baglar', async () => {
  const dataDir = tmpDir();
  try {
    let sid;
    let ids;
    let firstBackups;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Bağ', adminUsername: 'masa', adminPassword: PASS });
      sid = created.data.sessionId;
      const A = await api.connect(created.data.token);
      await api.srv.backups.runOnce(); // yedekte tur yok
      firstBackups = fs.readdirSync(path.join(dataDir, 'backups', sid));
      ids = [];
      for (const name of ['Tur 1', 'Tur 2']) ids.push((await A.opOk('snapshot:create', { name })).snapshot.id);
      await api.srv.db.flush();
    });
    // kapanis yedegi turlari tasir: yalniz turlardan onceki yedek kalir, sonra oturum dosyasi bozulur
    const bdir = path.join(dataDir, 'backups', sid);
    for (const name of fs.readdirSync(bdir)) if (!firstBackups.includes(name)) fs.rmSync(path.join(bdir, name), { recursive: true, force: true });
    fs.writeFileSync(sessionFileOf(dataDir, sid), '{bozuk');
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.ok(s, 'yedekten kuruldu');
      assert.deepEqual(s.snapshots.map((n) => n.id).sort(), [...ids].sort());
      assert.deepEqual(s.snapshots.map((n) => n.name), ['Tur 1', 'Tur 2']);
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// 21 Kasim 2026 kullanici karari: bu test eskiden hesap basina 100 yanlis denemeden sonra 429 bekliyordu (dogru sifre
// de pencere bitene kadar reddediliyordu). Iddia tersine cevrildi: arsivden geri getirme girisle ayni yoldan gecer ve
// yanlis sifre seli dogru sifreyi engelleyemez.
test('v7-2: arsivden geri getirmede yanlis sifre seli kilit uretmez (21 Kasim karari): 112 yanlis sonra dogru sifre gecer, /login ile ayni kural', async () => {
  await withServer({}, async (api) => {
    const created = await api.http('POST', '/api/sessions', { name: 'Sınırlı', adminUsername: 'masa', adminPassword: PASS });
    const A = await api.connect(created.data.token);
    await A.opOk('session:archive');
    const code = created.data.code;
    for (let batch = 0; batch < 14; batch++) {
      const rs = await Promise.all(Array.from({ length: 8 }, () => api.http('POST', '/api/sessions/unarchive', { code, username: 'masa', password: 'yanlis123' })));
      for (const r of rs) assert.equal(r.status, 401, String(r.status));
    }
    // giris ekrani da ayni hesap icin kilitlenmedi (komite arsivde oldugundan 401, 429 degil)
    assert.equal((await api.http('POST', '/api/login', { code, username: 'masa', password: PASS })).status, 401);
    const back = await api.http('POST', '/api/sessions/unarchive', { code, username: 'masa', password: PASS });
    assert.equal(back.status, 200, JSON.stringify(back.data));
    assert.ok(back.data.token);
    assert.equal((await api.http('POST', '/api/login', { code, username: 'masa', password: PASS })).status, 200);
  });
});

test('v7-2: sil: onay adi birebir, dosyalar trash/ altina (yedekler dahil), soketler kapanir; geri getirilemez', async () => {
  const dataDir = tmpDir();
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Silinecek Komite', nameEn: 'Doomed', adminUsername: 'masa', adminPassword: PASS });
      const sid = created.data.sessionId;
      const code = created.data.code;
      const A = await api.connect(created.data.token);
      await A.opOk('profile:create', { username: 'delege', password: PASS, role: 'delegate', displayName: 'Delege' });
      const D = await api.connect(await api.login(code, 'delege'));
      const snap = (await A.opOk('snapshot:create', { name: 'T' })).snapshot;
      assert.equal(await api.srv.backups.runOnce(), 1);
      const s = api.srv.db.get(sid);
      for (const bad of [undefined, '', 'silinecek komite', 'Silinecek Komite ', 'Başka', { a: 1 }]) {
        const r = await A.op('session:delete', { confirm: bad });
        assert.equal(r.ok, false, String(bad));
        assert.match(r.error, /adını birebir/);
        assert.match(r.errorEn, /exactly/);
      }
      const dr = await D.op('session:delete', { confirm: 'Silinecek Komite' });
      assert.equal(dr.ok, false);
      assert.match(dr.errorEn, /Crisis Staff/);
      assert.equal(api.srv.db.get(sid), s, 'reddedilen silme hicbir sey yapmaz');
      assert.ok(fs.existsSync(sessionFileOf(dataDir, sid)));

      const r = await A.opOk('session:delete', { confirm: 'Doomed' });
      assert.equal(r.deleted, true);
      assert.match(r.dir, /^trash[\\/]s_[a-z0-9]+-/);
      await kapandi(A, D);
      for (const c of [A, D]) {
        const k = c.events('kicked').pop();
        assert.match(k.reason, /silindi/);
        assert.match(k.reasonEn, /deleted/);
        assert.equal(c.disconnected, true);
      }
      const tdir = path.join(dataDir, r.dir);
      assert.ok(fs.existsSync(path.join(tdir, `${sid}.json`)));
      assert.ok(fs.existsSync(path.join(tdir, 'snapshots', `${snap.id}.json`)));
      assert.equal(fs.readdirSync(path.join(tdir, 'backups')).length, 1);
      assert.ok(JSON.parse(fs.readFileSync(path.join(tdir, 'meta.json'), 'utf8')).deletedAt > 0);
      assert.equal(fs.existsSync(sessionFileOf(dataDir, sid)), false);
      assert.equal(fs.existsSync(path.join(dataDir, 'backups', sid)), false);
      assert.equal(api.srv.db.get(sid), null);
      assert.equal((await api.http('GET', `/api/lookup?code=${code}`)).status, 404);
      assert.equal((await api.http('POST', '/api/sessions/unarchive', { code, username: 'masa', password: PASS })).status, 401);
    });
    await withServer({ dataDir }, async (api) => {
      assert.equal(api.srv.db.count(), 0, 'cop yuklenmez');
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

test('v7-2: tasima duserse komite acik kalir, hicbir sey silinmez (iki dilli hata)', async () => {
  const dataDir = tmpDir();
  try {
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const created = await api.http('POST', '/api/sessions', { name: 'Kalıcı', adminUsername: 'masa', adminPassword: PASS });
      const sid = created.data.sessionId;
      const A = await api.connect(created.data.token);
      await A.opOk('snapshot:create', { name: 'T' });
      // archive/<id> yolunda dosya var: klasor kurulamaz
      fs.mkdirSync(path.join(dataDir, 'archive'), { recursive: true });
      fs.writeFileSync(path.join(dataDir, 'archive', sid), 'engel');
      const origErr = console.error;
      console.error = () => {};
      let r;
      try { r = await A.op('session:archive'); } finally { console.error = origErr; }
      assert.equal(r.ok, false);
      assert.match(r.error, /taşınamadı/);
      assert.match(r.errorEn, /could not be moved/);
      assert.ok(api.srv.db.get(sid));
      assert.ok(fs.existsSync(sessionFileOf(dataDir, sid)));
      assert.equal(roundFiles(dataDir, sid).length, 1);
      // komite calismaya devam eder
      await A.opOk('snapshot:create', { name: 'T2' });
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- istemci (kaynak denetimi; tarayici denemesi raporda)

test('v7-2 istemci: hesap menusunde arsivle/sil, giris ekraninda arsivdeki komite ve 404 olunca kalkan devam karti', () => {
  // v19 main.js bolmesi: arsivle/sil main-account.js, giris ekrani (arsiv, 404 karti) main-landing.js; iki dillilik butun bolme dosyalarinda
  const rd = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const main = rd('public/js/main-account.js');
  const landing = rd('public/js/main-landing.js');
  assert.match(main, /op\('session:archive'/);
  assert.match(main, /op\('session:delete', \{ confirm/);
  assert.match(landing, /\/api\/sessions\/unarchive/);
  assert.match(landing, /Arşivdeki komiteyi aç', 'Open an archived committee'/);
  assert.match(main, /Komiteyi arşivle…', 'Archive the committee…'/);
  assert.match(main, /Komiteyi sil…', 'Delete the committee…'/);
  assert.match(main, /data\/trash/);
  assert.match(landing, /res\.status === 404/);
  assert.match(landing, /function probeRecent/);
  const log = fs.readFileSync(path.join(ROOT, 'public', 'js', 'panels', 'log.js'), 'utf8');
  assert.match(log, /'dosyası yok', 'file missing'/);
  // kullanici metinleri iki dilli: t('...') tek argumanli cagri yok
  for (const [name, src] of [['main*.js', mainAll(rd)], ['log.js', log]]) {
    assert.equal(/\bt\('[^']*'\)/.test(src), false, `${name}: tek dilli t()`);
  }
});
