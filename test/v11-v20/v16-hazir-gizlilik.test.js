// SPEC-v16 6 (kol D): hazir kriz guncellemelerinin gizliligi ve kaliciligi, GERCEK sunucu ve soketlerle. Kurgusal
// Model BM kriz haritasi ve masa oyunu; zararsiz bir egitim ve oyun yazilimi. Delege ve gozlemci soketlerinin aldigi
// butun ham iletiler (onAny, tam durum dahil) taranir: paket basligi, notu, gorsel kimligi, acilis listesi ve tur adi
// hic gecmez; paket islemlerinden sonra delegeye hicbir ileti gitmez. Yayindan sonra kitledeki delege bulteni ve acilan
// ogeyi ayni iletide alir, pakete dair baska hicbir sey almaz. Gorsel baytlari, supurme, silme ucu, disk, yedek, proje.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { io as ioc } from 'socket.io-client';
import { startServer } from '../../server/index.js';
import { SOCKET_TOKEN_PARAM } from '../../server/realtime.js';
import { registerHooks } from 'node:module';
import { bariyer, kosulBekle } from '../yardimcilar/bekle.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const netFetch = globalThis.fetch;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v16-hazir-'));
const ADMIN_PW = 'gizli-sifre-16d';
const ADMIN_ERR = 'Bu işlem yalnız Kriz Masası (admin) içindir';
const TITLE = 'Paket başlığı Kestane';
const NOTE = 'Gizli not Karanfil';
const ROUND = 'Tur adı Ihlamur';
const TITLE2 = 'İkinci paket Mersin';

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
function png(seed = 1) {
  const w = 8; const h = 6;
  const raw = Buffer.alloc((w * 3 + 1) * h, seed);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

async function withServer(opts, fn) {
  const dataDir = opts.dataDir || tmp();
  const srv = await startServer({ port: 0, host: '127.0.0.1', quiet: true, backupIntervalMs: 0, mediaSweepMs: 0, ...opts, dataDir });
  const base = `http://127.0.0.1:${srv.port}`;
  const socks = [];
  const api = {
    base, srv, dataDir,
    async http(method, url, body, { token } = {}) {
      const h = { Accept: 'application/json' };
      if (body !== undefined) h['Content-Type'] = 'application/json';
      if (token) h.Authorization = `Bearer ${token}`;
      const res = await netFetch(base + url, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body) });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, data, text };
    },
    async upload(sid, token, buf) {
      const res = await netFetch(`${base}/api/sessions/${sid}/media`, {
        method: 'POST', body: buf,
        headers: { 'Content-Type': 'image/png', 'X-Nomos-Media-Name': 'foto.png', 'X-Nomos-Media-Size': '8,6', Authorization: `Bearer ${token}` },
      });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    async media(sid, mid, token) {
      const res = await netFetch(`${base}/api/sessions/${sid}/media/${mid}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
      await res.arrayBuffer();
      return res.status;
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        sock.onAny((event, data) => c.msgs.push({ event, data }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
        c.raw = (from = 0) => JSON.stringify(c.msgs.slice(from));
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
    if (!opts.keepDir) fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

async function setup(api) {
  const created = (await api.http('POST', '/api/sessions', { name: 'Hazır', adminUsername: 'masa', adminPassword: ADMIN_PW })).data;
  const sid = created.sessionId;
  const A = await api.connect(created.token);
  const A2 = await api.connect(created.token);
  const mk = async (username, role) => (await A.opOk('profile:create', { username, password: `pw-${username}`, role })).profile;
  const d1 = await mk('lubnan', 'delegate');
  const d2 = await mk('israil', 'delegate');
  await mk('basin', 'observer');
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const tD1 = await login('lubnan');
  const tD2 = await login('israil');
  const D1 = await api.connect(tD1);
  const D2 = await api.connect(tD2);
  const O = await api.connect(await login('basin'));
  const layer = (await A.opOk('layer:create', { layer: { name: 'Gizli katman', visibility: { mode: 'admin' } } })).layer;
  const item = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Gizli birlik', geometry: { type: 'Point', coordinates: [35.5, 33.8] } } })).item;
  const item2 = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, title: 'Gizli ikinci', geometry: { type: 'Point', coordinates: [35.6, 33.9] } } })).item;
  return { created, sid, A, A2, D1, D2, O, d1, d2, tD1, tD2, layer, item, item2, login };
}

test('canli gizlilik: paket islemleri delege ve gozlemciye hic ileti gondermez; yayin yalniz bulteni ve acilan ogeyi verir', async () => {
  await withServer({}, async (api) => {
    const { created, sid, A, A2, D1, D2, O, d1, tD1, tD2, item, item2 } = await setup(api);
    for (const c of [D1, D2, O, A2]) await bariyer(c);
    for (const c of [D1, D2, O]) assert.equal(Object.prototype.hasOwnProperty.call(c.state().session, 'prepared'), false, 'delege meta\'sinda anahtar yok');
    assert.deepEqual(A.state().session.prepared, [], 'Kriz Masasi meta\'sinda bos dizi');
    const up = await api.upload(sid, created.token, png(3));
    assert.equal(up.status, 201);
    const mid = up.data.media.id;
    const revs = [D1, D2, O].map((c) => c.state().session.rev);
    let n = [A, A2, D1, D2, O].map((c) => c.msgs.length);

    // 1) kaydet, guncelle, ikinci paket, sirala, sil: delege ve gozlemciye tek ileti bile yok
    const p = (await A.opOk('prepared:save', {
      title: TITLE, text: NOTE, media: [mid], visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] },
      itemId: item.id, reveal: { items: [item.id] }, saveRound: true, roundName: ROUND,
    })).prepared;
    const q = (await A.opOk('prepared:save', { title: TITLE2 })).prepared;
    await A.opOk('prepared:move', { id: q.id, dir: -1 });
    const p2 = (await A.opOk('prepared:update', { id: p.id, ifUpdatedAt: p.updatedAt, reveal: { items: [item.id, item2.id] } })).prepared;
    await A.opOk('prepared:delete', { id: q.id });
    for (const c of [D1, D2, O, A2]) await bariyer(c);
    [D1, D2, O].forEach((c, i) => assert.equal(c.msgs.length, n[i + 2], 'delege ve gozlemciye ileti yok'));
    const adm = A2.msgs.slice(n[1]).filter((m) => m.event === 'patch' && m.data.session && m.data.session.prepared);
    assert.equal(adm.length, 5, 'ikinci Kriz Masasi sekmesi her islemde listeyi alir');
    assert.equal(adm.at(-1).data.session.prepared[0].title, TITLE);
    // delege paketi goremez, gorseli alamaz, islem gonderemez (genel yonetici hatasi)
    assert.equal(await api.media(sid, mid, tD1), 404, 'pakete bagli gorsel delegeye yok');
    assert.equal(await api.media(sid, mid, created.token), 200);
    for (const c of [D1, O]) {
      for (const [kind, body] of [['prepared:save', { title: 'x' }], ['prepared:update', { id: p.id, text: 'x' }], ['prepared:move', { id: p.id, dir: 1 }],
        ['prepared:delete', { id: p.id }], ['prepared:publish', { id: p.id, ifUpdatedAt: p2.updatedAt }], ['prepared:publish', { id: 'pr_yokyokyok', ifUpdatedAt: 1 }]]) {
        const r = await c.op(kind, body);
        assert.notEqual(r.ok, true, kind);
        assert.equal(r.error, ADMIN_ERR, 'kimligin varligini soylemeyen genel metin');
      }
    }
    // yeni baglanan delege ve gozlemci tam durumu
    const D1b = await api.connect(tD1);
    for (const c of [D1, D2, O, D1b]) {
      const raw = c.raw();
      for (const secret of [TITLE, TITLE2, NOTE, ROUND, mid, p.id, q.id, '"prepared"', 'reveal']) assert.equal(raw.includes(secret), false, `${secret} sizdi`);
    }

    // 2) yayin: D1 bulteni ve iki ogeyi ayni iletide alir; D2 ve gozlemci hicbir sey almaz
    n = [A, A2, D1, D2, O].map((c) => c.msgs.length);
    const r = await A.opOk('prepared:publish', { id: p.id, ifUpdatedAt: p2.updatedAt });
    assert.equal(r.revealed.items, 2);
    assert.ok(r.round && r.round.name === ROUND);
    for (const c of [D1, D2, O, A2]) await bariyer(c);
    assert.equal(D2.msgs.length, n[3], 'kitle disindaki delegeye ileti yok');
    assert.equal(O.msgs.length, n[4], 'gozlemciye ileti yok');
    const got = D1.msgs.slice(n[2]);
    assert.equal(got.length, 1, 'tek ileti');
    const msg = got[0].data;
    const bulls = got[0].event === 'state' ? msg.bulletins : msg.bulletins.upsert;
    const items = got[0].event === 'state' ? msg.items : msg.items.upsert;
    assert.equal(bulls.length, 1);
    assert.equal(bulls[0].text, NOTE);
    assert.equal(bulls[0].itemId, item.id, 'bag ogesi ayni iletide acildi, bag gider');
    assert.deepEqual(items.map((i) => i.id).sort(), [item.id, item2.id].sort());
    const raw = D1.raw(n[2]);
    for (const secret of [TITLE, ROUND, p.id, '"prepared"', 'reveal', 'visibility', 'allowedProfiles']) assert.equal(raw.includes(secret), false, `${secret} yayinda sizdi`);
    // Kriz Masasi: paket listeden kalkti, tur Gecmis'te
    const st = A2.msgs.slice(n[1]).filter((m) => m.event === 'patch');
    assert.ok(st.some((m) => m.data.session && Array.isArray(m.data.session.prepared) && m.data.session.prepared.length === 0));
    assert.ok(st.some((m) => (m.data.log || []).some((l) => l.action === 'prepared:publish')));
    assert.equal(api.srv.db.get(sid).snapshots.at(-1).name, ROUND);
    assert.equal('prepared' in api.srv.db.get(sid), false);
    // gorsel artik bultenin: kitledeki delege alir, digeri alamaz
    assert.equal(await api.media(sid, mid, tD1), 200);
    assert.equal(await api.media(sid, mid, tD2), 404);
    // delegenin sirasi paket islemleriyle atlamadi: yayin tek artis
    assert.equal(D1b.state().session.rev, revs[0], 'baglanti anindaki rev paket islemlerini saymadi');
    // ikinci yayin: bulunamadi, ikinci bulten yok
    const again = await A.op('prepared:publish', { id: p.id, ifUpdatedAt: p2.updatedAt });
    assert.equal(again.ok, false);
    assert.equal(again.errorEn, 'Prepared update not found; it may have been published or deleted');
    assert.equal(api.srv.db.get(sid).bulletins.length, 1);
  });
});

test('canli dayaniklilik: yayinda dusen dogrulama oturumu degistirmez ve on adimda yazilan tur dosyasi silinir', async () => {
  await withServer({}, async (api) => {
    const { sid, A, D1, d1 } = await setup(api);
    for (let i = 0; i < 3; i++) {
      const b = (await A.opOk('bulletin:add', { text: `Sabit ${i}`, visibility: { mode: 'public' } })).bulletin;
      await A.opOk('bulletin:pin', { id: b.id });
    }
    const p = (await A.opOk('prepared:save', { text: 'Sabit paket', visibility: { mode: 'custom', allowedProfiles: [d1.id], allowedGroups: [] }, pinned: true, saveRound: true, roundName: 'Düşecek tur' })).prepared;
    const dir = path.join(api.dataDir, 'snapshots', sid);
    const files = () => (fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : []);
    const before = files();
    const s = api.srv.db.get(sid);
    const snap = JSON.stringify({ ...s, savedAt: 0 });
    const n = D1.msgs.length;
    const r = await A.op('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt });
    assert.equal(r.ok, false);
    assert.equal(r.error, 'En fazla 3 bülten sabitlenebilir; önce birinin sabitlemesini kaldırın');
    await kosulBekle(() => files().length === before.length, { ne: 'tur dosyasi silindi' });
    assert.deepEqual(files(), before);
    assert.equal(JSON.stringify({ ...s, savedAt: 0 }), snap, 'oturum ayni');
    await bariyer(D1);
    assert.equal(D1.msgs.length, n);
    // ifUpdatedAt uyusmazligi (baska sekme degistirdi)
    await A.opOk('prepared:update', { id: p.id, ifUpdatedAt: p.updatedAt, pinned: false });
    const stale = await A.op('prepared:publish', { id: p.id, ifUpdatedAt: p.updatedAt });
    assert.equal(stale.ok, false);
    assert.equal(stale.errorEn, 'This prepared update was changed in another tab; open it again and check');
    await kosulBekle(() => files().length === before.length, { ne: 'tur dosyasi silindi (2)' });
  });
});

test('canli kalicilik: supurme paket gorselini korur, silme ucu 409, paket silinince dosya gider; disk, yedek, proje', async () => {
  const dataDir = tmp();
  try {
    let sid;
    let file;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const { created, A, item } = await setup(api);
      sid = created.sessionId;
      file = path.join(dataDir, 'sessions', `${sid}.json`);
      await kosulBekle(() => fs.existsSync(file) && JSON.parse(fs.readFileSync(file, 'utf8')).items.length === 2, { ne: 'oturum dosyasi' });
      assert.equal(fs.readFileSync(file, 'utf8').includes('"prepared"'), false, 'alansiz kayit');
      await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
      const bdir = path.join(dataDir, 'backups', sid);
      const b0 = JSON.parse(fs.readFileSync(path.join(bdir, fs.readdirSync(bdir).sort().at(-1)), 'utf8'));
      assert.equal('prepared' in b0.session, false, 'yedege bos alan yazilmaz');
      const exp0 = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
      assert.equal('prepared' in exp0.data, false);

      const m1 = (await api.upload(sid, created.token, png(5))).data.media.id;
      const m2 = (await api.upload(sid, created.token, png(6))).data.media.id;
      const p = (await A.opOk('prepared:save', { title: 'Kalıcı', text: 'Not', media: [m1, m2], reveal: { items: [item.id] } })).prepared;
      // 25 saat sonrasinin supurmesi paket gorsellerini silmez
      assert.equal(await api.srv.sweepMedia({ now: Date.now() + 25 * 3600 * 1000 }), 0);
      assert.equal(await api.media(sid, m1, created.token), 200);
      // silme ucu: pakete bagli dosya 409
      const del = await api.http('DELETE', `/api/sessions/${sid}/media/${m1}`, undefined, { token: created.token });
      assert.equal(del.status, 409);
      assert.equal(del.data.error, 'Bu görsel bir hazır güncellemede; önce oradan çıkarın');
      assert.equal(del.data.errorEn, 'This image is in a prepared update; remove it from there first');
      // gorsel paketten cikarilinca dosya hemen silinir
      await A.opOk('prepared:update', { id: p.id, media: [m2] });
      await kosulBekle(async () => (await api.media(sid, m1, created.token)) === 404, { ne: 'cikan gorsel silindi' });
      // disk, yedek, proje
      await kosulBekle(() => { try { return 'prepared' in JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return false; } }, { ne: 'paket diske' });
      assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).prepared[0].title, 'Kalıcı');
      await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
      const b1 = JSON.parse(fs.readFileSync(path.join(bdir, fs.readdirSync(bdir).sort().at(-1)), 'utf8'));
      assert.equal(b1.session.prepared[0].id, p.id, 'otomatik yedek paketleri tasir');
      const exp = await api.http('GET', `/api/sessions/${sid}/export`, undefined, { token: created.token });
      assert.equal(exp.data.prepared[0].id, p.id);
      const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
      assert.equal(imp.status, 201, imp.text);
      const s2 = api.srv.db.get(imp.data.sessionId);
      assert.equal(s2.prepared[0].id, p.id);
      assert.equal(s2.prepared[0].title, 'Kalıcı');
      assert.equal('media' in s2.prepared[0], false, 'proje gorselsiz');
      assert.deepEqual(s2.prepared[0].reveal, { items: [item.id] });
    });
    // yeniden acilis: paket ve gorsel yerinde; paket silinince dosya gider
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.equal(s.prepared.length, 1);
      const token = (await api.http('POST', '/api/login', { code: s.code, username: 'masa', password: ADMIN_PW })).data.token;
      const A = await api.connect(token);
      const mid = s.prepared[0].media[0].id;
      assert.equal(await api.media(sid, mid, token), 200);
      await A.opOk('prepared:delete', { id: s.prepared[0].id });
      await kosulBekle(async () => (await api.media(sid, mid, token)) === 404, { ne: 'paket silinince gorsel silindi' });
      await kosulBekle(() => { try { return !('prepared' in JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return false; } }, { ne: 'alan diskten kalkti' });
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});

// v16 duzeltme R4-7 (M34): bozuk oturum dosyasi otomatik yedekten kurulunca hazir guncellemeler kaybolmaz
test('canli kalicilik: bozuk dosya yedekten kurulunca hazir guncellemeler geri gelir', async () => {
  const dataDir = tmp();
  try {
    let sid;
    let pid;
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const { created, A } = await setup(api);
      sid = created.sessionId;
      pid = (await A.opOk('prepared:save', { title: 'Yedekteki paket', text: 'Not' })).prepared.id;
      await api.srv.backups.backupSession(api.srv.db.get(sid), { force: true });
    });
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    const text = fs.readFileSync(file, 'utf8');
    fs.writeFileSync(file, text.slice(0, Math.floor(text.length / 2)));
    await withServer({ dataDir, keepDir: true }, async (api) => {
      const s = api.srv.db.get(sid);
      assert.ok(s, 'yedekten kuruldu');
      assert.deepEqual((s.prepared || []).map((p) => [p.id, p.title]), [[pid, 'Yedekteki paket']]);
    });
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
