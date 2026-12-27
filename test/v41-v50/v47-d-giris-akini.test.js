// Nomos: kurgusal Model BM kriz haritasi (zararsiz masa oyunu). SPEC-v47 D4: ilk giris akini. Paylasilan ikon kopyasi ve saklanan metin
// izleyicinin gordugunu degistirmez; ayni taraf girisiyle giren delegelerin dogru sifresi bir kez hesaplanir, yanlisi her zaman.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { filterStateFor } from '../../shared/visibility.js';
import { wireContext, wireParser, stateText } from '../../server/state-wire.js';
import { hashPassword, verifyPassword } from '../../server/auth.js';
import { landWarmer, heldList } from '../../server/land-occupied.js';
import { landPoints, provinceGeoms } from '../../server/land-points.js';
import { startServer } from '../../server/index.js';
import { scene, PUB } from '../yardimcilar/v46-toprak-ortak.js';

const require = createRequire(import.meta.url);
const { Encoder, Decoder } = createRequire(require.resolve('socket.io'))('socket.io-parser');

// Tekrarlanabilir rastgele
const rng = (seed) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };

function committee(seed) {
  const r = rng(seed);
  const one = (l) => l[Math.floor(r() * l.length)];
  const chance = (p) => r() < p;
  const people = ['p1', 'p2', 'p3', 'p4'];
  const vis = () => one([{ mode: 'public' }, { mode: 'inherit' }, { mode: 'admin' }, { mode: 'custom', allowedProfiles: [one(people)], allowedGroups: ['g1'] }]);
  const items = Array.from({ length: 80 }, (_, i) => {
    const it = { id: `i${i}`, type: 'marker', layerId: one(['l1', 'l2']), title: `Birlik ${i}`, titleEn: '', description: 'not', descriptionEn: '', imageUrl: '', status: 'active',
      geometry: { type: 'Point', coordinates: [i % 40, i % 30] }, createdAt: 1, updatedAt: 1, icon: { key: 'zm:armor', paletteId: '' }, style: { paletteId: '' }, visibility: vis() };
    if (chance(0.7)) it.factionId = one(['f1', 'f2']);
    if (chance(0.7)) it.forces = [{ typeId: 'u1', count: 1 + Math.floor(r() * 5000) }];
    if (chance(0.3)) it.createdBy = one(people);
    if (chance(0.2)) it.editors = [one(people)];
    if (chance(0.2)) it.forcesHidden = true;
    if (chance(0.2)) it.forcesFor = { profiles: [one(people)], groups: [] };
    if (chance(0.3)) it.intel = { profiles: [one(people)], groups: chance(0.5) ? ['g1'] : [] };
    if (chance(0.2)) it.intelNotes = false;
    if (chance(0.2)) it.fort = 'trench';
    if (chance(0.2)) it.economy = { kind: 'factory', owner: one(['TUR', 'i0']), income: 5, note: 'gizli rakam' };
    if (chance(0.2)) { it.title = 'Mavi 3. Kolordu'; it.cover = { party: 'Mavi', f: it.factionId, name: 'Kolordu' }; }
    if (chance(0.15)) it.listOrder = Math.floor(r() * 9);
    if (chance(0.5)) it.payer = 'TUR';
    return it;
  });
  return {
    session: { id: 's', name: 'K', rev: 1, intelSalt: 'tuz', settings: {} }, me: null,
    profiles: people.map((id, i) => ({ id, username: id, role: i === 3 ? 'observer' : 'delegate', canEdit: i !== 1, groupIds: i === 2 ? ['g1'] : [], displayName: id })),
    groups: [{ id: 'g1', name: 'G' }], layers: [{ id: 'l1', name: 'A', order: 0, visibility: { mode: 'public' } }, { id: 'l2', name: 'B', order: 1, visibility: vis() }],
    items, countries: {}, palette: [], factions: [{ id: 'f1', name: 'Mavi', profileIds: ['p1'] }, { id: 'f2', name: 'Kızıl', groupIds: ['g1'] }], relations: {},
    unitTypes: [{ id: 'u1', name: 'Piyade', category: 'infantry' }], battles: [], bulletins: [], log: [], online: [],
    govs: { TUR: { id: 'TUR', currency: 'TRY', delegation: { profiles: ['p1'], groups: [] }, econ: { gdp: 5e11, budget: 123456789 }, secret: [] } },
  };
}
const plain = (v) => JSON.parse(JSON.stringify(v));

test('paylasilan kopyalar ve saklanan metin: her izleyici tek basina suzulmus durumun aynisini alir', () => {
  let shared = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const st = committee(seed);
    const ctx = wireContext(st);
    const views = [];
    for (const p of [...st.profiles, st.profiles[0]]) {
      const alone = filterStateFor(st, p);
      const fast = filterStateFor(st, p, ctx);
      assert.deepEqual(plain(fast), plain(alone), `tohum ${seed}, ${p.id}`);
      assert.deepEqual(JSON.parse(stateText(fast)), plain(alone), `tohum ${seed}, ${p.id}: metin`);
      views.push(fast);
    }
    const first = new Set(views[0].items);
    shared += views[1].items.filter((it) => first.has(it)).length;
  }
  assert.ok(shared > 200, `ayni icerikli kopyalar izleyiciler arasinda tek nesne olur (${shared})`);
});

test('tel bicimi Socket.IO ile ayni: istemcinin cozucusu ayni iletiyi okur', () => {
  const st = filterStateFor(committee(7), committee(7).profiles[0], wireContext(committee(7)));
  const read = (enc, packet) => { const d = new Decoder(); let out; d.on('decoded', (p) => { out = p; }); for (const part of enc.encode(packet)) d.add(Buffer.isBuffer(part) ? part : `${part}`); return out; };
  const fast = new wireParser.Encoder();
  for (const data of [['state', { ...st, buildId: 'x', yok: undefined }], ['patch', { rev: 3, items: { upsert: [{ id: 'a', t: 'ç"\\' }], remove: [] } }], ['notice', { message: 'a' }], ['ikili', Buffer.from('ab')]]) {
    const packet = { type: 2, nsp: '/', data };
    assert.deepEqual(read(fast, { ...packet }), read(new Encoder(), { ...packet }), data[0]);
  }
  assert.deepEqual(fast.encode({ type: 3, nsp: '/', id: 4, data: [{ ok: true }] }), new Encoder().encode({ type: 3, nsp: '/', id: 4, data: [{ ok: true }] }));
});

test('ayni giris: dogru sifre bir kez hesaplanir, yanlis sifre her zaman; ozet degisince eskisi gecmez', async () => {
  const stored = await hashPassword('deneme-47');
  const real = crypto.scrypt;
  let runs = 0;
  crypto.scrypt = (...a) => { runs++; return real(...a); };
  try {
    assert.equal(await verifyPassword('deneme-47', stored), true);
    for (let i = 0; i < 50; i++) assert.equal(await verifyPassword('deneme-47', stored), true);
    assert.equal(runs, 1, 'yuz delege ayni girisle: tek hesap');
    for (let i = 0; i < 3; i++) assert.equal(await verifyPassword('deneme-48', stored), false);
    assert.equal(runs, 4, 'yanlis sifre hep tam dogrulamadan gecer');
    assert.equal(await verifyPassword('deneme-47', await hashPassword('yeni-sifre')), false, 'sifre degisti');
    assert.equal(await verifyPassword('deneme-47', null), false, 'olmayan giris');
    assert.equal(await verifyPassword(undefined, stored), false);
  } finally { crypto.scrypt = real; }
});

test('harita hazirligi dilimlidir: birligi olmayan komitede hemen biter, birlikli komitede sure dolunca birakir, sonucu degistirmez', () => {
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  assert.equal(landWarmer(c.s)(0), true, 'birlik yok: is yok');
  const type = c.act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType.id;
  const [a, b] = ['TUR', 'SYR'].map((country, i) => { const id = c.act('faction:create', { faction: { name: `T${i}` } }).data.faction.id; c.act('faction:update', { id, patch: { country } }); return id; });
  c.act('faction:relations', { set: [{ a, b, relation: 'hostile' }] });
  c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: 'B', geometry: { type: 'Point', coordinates: [36.17, 36.2] }, factionId: b, forces: [{ typeId: type, count: 9000 }], visibility: PUB } });
  const was = JSON.stringify(heldList(c.s));
  assert.notEqual(was, '[]');
  const step = landWarmer(c.s);
  assert.equal(step(0), false, 'sure yok: sonraki dilime kalir');
  while (!step(25));
  assert.equal(JSON.stringify(heldList(c.s)), was);
});

test('sunucu acilinca en son komitenin il dosyalari kimse baglanmadan okunur', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v47d-'));
  const { s, act, layer } = scene({ countries: ['TUR'], fill: true });
  const type = act('unitType:create', { unitType: { name: 'P', category: 'infantry' } }).data.unitType.id;
  const party = act('faction:create', { faction: { name: 'T' } }).data.faction.id;
  act('item:create', { item: { type: 'marker', layerId: layer, title: 'B', geometry: { type: 'Point', coordinates: [138.5, 36.2] }, factionId: party, forces: [{ typeId: type, count: 9 }], visibility: PUB } });
  fs.mkdirSync(path.join(root, 'sessions'), { recursive: true });
  fs.writeFileSync(path.join(root, 'sessions', `${s.id}.json`), JSON.stringify(s));
  const real = fs.readFileSync;
  let seen = null;
  const read = new Promise((ok) => { seen = ok; });
  let srv = null;
  let late = null;
  try {
    srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, dataDir: root, backupIntervalMs: 0, mediaSweepMs: 0, idleSweepMs: 0, localBackup: false, warmMs: 0 }); // acilmadan once hazirlanmazsa (ya da sigmazsa) arka planda
    assert.equal(srv.db.count(), 1);
    assert.ok(srv.io.encoder instanceof wireParser.Encoder, 'sunucu hizli yaziciyi kullanir');
    fs.readFileSync = (f, ...a) => { if (String(f).endsWith('JPN.json')) seen(true); return real(f, ...a); }; // acilis il adlari icin ayni dosyayi okur: ondan sonrasi sayilir
    assert.equal(await Promise.race([read, new Promise((ok) => { late = setTimeout(ok, 20000, false); })]), true);
  } finally {
    clearTimeout(late);
    fs.readFileSync = real;
    if (srv) await srv.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('birligin ili noktalar kurulmadan bulunur: il listesi ve sirasi noktalarinkiyle ayni', () => {
  for (const id of ['TUR', 'SYR', 'CYP', 'CYN', 'GBR', 'PGA', 'JPN', 'VAT', 'ATA']) {
    const p = landPoints(id);
    assert.deepEqual([...provinceGeoms(id).keys()], p ? p.codes : [], id);
  }
});
