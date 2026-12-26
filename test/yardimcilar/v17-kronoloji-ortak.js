// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 C (kronoloji) testlerinin ortak yardimcisi: gercek sunucu,
// gercek REST istekleri ve soketlerle demo komite kurulumu. Dosya adi .test.js ile bitmez (npm test ayrica kosturmaz).
// Kurulumdaki "catisma", "kayip" sayilari masa oyununun kurgusal degerleridir.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { registerHooks } from 'node:module';
import { io as ioc } from 'socket.io-client';
import { wholeGovs } from './gov-tel.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const { startServer } = await import('../../server/index.js');
const { SOCKET_TOKEN_PARAM } = await import('../../server/realtime.js');

export const netFetch = globalThis.fetch;
export const fixture = (name) => fs.readFileSync(new URL(`./fixtures/v12-gorsel2/${name}`, import.meta.url));
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17-kron-'));

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body) >>> 0);
  return Buffer.concat([len, body, crc]);
}
export function png(seed = 1, w = 8, h = 6) {
  const raw = Buffer.alloc((w * 3 + 1) * h, seed);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr), pngChunk('IDAT', zlib.deflateSync(raw)), pngChunk('IEND', Buffer.alloc(0))]);
}

export async function withServer(opts, fn) {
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
      return { status: res.status, data, text, headers: res.headers };
    },
    // Kronoloji istegi. Doner: { status, text, headers, data (hata govdesi) }
    async chronicle(sid, token, query = 'scope=public', { signal } = {}) {
      const res = await netFetch(`${base}/api/sessions/${sid}/chronicle?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {}, signal });
      const text = await res.text();
      let data = null;
      try { data = JSON.parse(text); } catch { data = null; }
      return { status: res.status, text, headers: res.headers, data };
    },
    async upload(sid, token, buf, { mime = 'image/png', name = 'foto.png', size = '8,6', of } = {}) {
      const headers = { 'Content-Type': mime, 'X-Nomos-Media-Name': encodeURIComponent(name), 'X-Nomos-Media-Size': size, Authorization: `Bearer ${token}` };
      if (of) headers['X-Nomos-Media-Of'] = of;
      const res = await netFetch(`${base}/api/sessions/${sid}/media`, { method: 'POST', body: buf, headers });
      return { status: res.status, data: await res.json().catch(() => null) };
    },
    connect(token) {
      return new Promise((resolve, reject) => {
        const sock = ioc(base, { auth: { token }, query: { [SOCKET_TOKEN_PARAM]: token }, transports: ['websocket'], reconnection: false, forceNew: true });
        socks.push(sock);
        const c = { sock, msgs: [] };
        const whole = wholeGovs(); // parca kart yamasi birlesir (SPEC-v46 O1)
        sock.onAny((event, data) => c.msgs.push({ event, data: whole(event, data) }));
        c.op = (kind, payload = {}) => new Promise((r) => sock.emit('op', { kind, ...payload }, r));
        c.opOk = async (kind, payload) => {
          const r = await c.op(kind, payload);
          assert.equal(r.ok, true, `${kind}: ${r.error} / ${r.errorEn}`);
          return r.data;
        };
        c.state = () => [...c.msgs].reverse().find((m) => m.event === 'state')?.data;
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

// Ayirt edici sozcukler: herkese acik dosyada YALNIZ PUB_* gecmeli
export const W = {
  committee: 'Kronoloji Komitesi',
  pubText: 'Açık bülten Lale',
  pubLinkedHidden: 'Açık ama gizli bağlı Nergis',
  pubLinkedPublic: 'Açık bağlı Gül',
  pinnedText: 'Sabit açık bülten Sümbül',
  adminText: 'Gizli bülten Papatya',
  customText: 'Seçili bülten Menekşe',
  hiddenItem: 'Gizli üs Zeytin',
  publicItem: 'Açık liman Defne',
  round: 'Tur adı Ihlamur',
  roundEn: 'Round Linden',
  factionA: 'Mavi Cephe Kartal',
  factionB: 'Kızıl Hat Şahin',
  prepared: 'Hazır güncelleme Kestane',
  view: 'Görünüm Fesleğen',
  group: 'Arap Birliği Grubu',
  d1: 'Lübnan Heyeti',
  gameDate: '2031-03-14',
  roundDate: '2031-03-10',
};

// Kurulum: komite; delege (lubnan, israil), gozlemci (basin); acik ve gizli katman/oge; uc bulten turu + bagli
// bultenler + sabit bulten; gorseller (GPS'li JPEG acik bultende, PNG gizli bultende); tur (oyun tarihli);
// uygulanmis ve uygulanmamis catisma; hazir guncelleme ve kayitli gorunum.
export async function setupCommittee(api) {
  const created = (await api.http('POST', '/api/sessions', { name: W.committee, adminUsername: 'masa', adminPassword: 'gizli-sifre-17c' })).data;
  const sid = created.sessionId;
  const A = await api.connect(created.token);
  const mk = async (username, role, displayName) => (await A.opOk('profile:create', { username, password: `pw-${username}`, role, displayName })).profile;
  const d1 = await mk('lubnan', 'delegate', W.d1);
  await mk('israil', 'delegate', 'İsrail Heyeti');
  await mk('basin', 'observer', 'Basın');
  const login = async (u) => (await api.http('POST', '/api/login', { code: created.code, username: u, password: `pw-${u}` })).data.token;
  const tD1 = await login('lubnan');
  const tD2 = await login('israil');
  const tO = await login('basin');
  const s = api.srv.db.get(sid);
  s.settings = { ...s.settings, gameDate: W.gameDate };
  const pubLayer = (await A.opOk('layer:create', { layer: { name: 'Açık katman', visibility: { mode: 'public' } } })).layer;
  const hidLayer = (await A.opOk('layer:create', { layer: { name: 'Gizli katman', visibility: { mode: 'admin' } } })).layer;
  const pubItem = (await A.opOk('item:create', { item: { type: 'marker', layerId: pubLayer.id, title: W.publicItem, geometry: { type: 'Point', coordinates: [35.5, 33.8] } } })).item;
  const hidItem = (await A.opOk('item:create', { item: { type: 'marker', layerId: hidLayer.id, title: W.hiddenItem, geometry: { type: 'Point', coordinates: [35.6, 33.9] } } })).item;
  const gpsUp = await api.upload(sid, created.token, fixture('foto-yon6.jpg'), { mime: 'image/jpeg', name: 'dik-foto.jpg', size: '16,8' });
  assert.equal(gpsUp.status, 201, JSON.stringify(gpsUp.data));
  const hidUp = await api.upload(sid, created.token, png(9), { name: 'gizli-gorsel.png' });
  assert.equal(hidUp.status, 201);
  // tur: oyun tarihi tur dosyasina girer
  const round = (await A.opOk('snapshot:create', { name: W.round, nameEn: W.roundEn })).snapshot;
  const add = async (payload) => (await A.opOk('bulletin:add', payload)).bulletin;
  const bPub = await add({ text: W.pubText, visibility: { mode: 'public' }, media: [gpsUp.data.media.id] });
  const bAdmin = await add({ text: W.adminText, visibility: { mode: 'admin' }, media: [hidUp.data.media.id] });
  const bCustom = await add({ text: W.customText, visibility: { mode: 'custom', allowedProfiles: [d1.id] } });
  const bHidLink = await add({ text: W.pubLinkedHidden, visibility: { mode: 'public' }, itemId: hidItem.id });
  const bPubLink = await add({ text: W.pubLinkedPublic, visibility: { mode: 'public' }, itemId: pubItem.id });
  const bPinned = await add({ text: W.pinnedText, visibility: { mode: 'public' } });
  await A.opOk('bulletin:pin', { id: bPinned.id });
  // savas verisi dogrudan oturuma (kurgusal rapor; tallyReports ile ayni girdi)
  s.factions = [{ id: 'f_maviaa1', name: W.factionA, order: 0 }, { id: 'f_kirmz11', name: W.factionB, order: 1 }];
  s.groups = [...(s.groups || []), { id: 'g_arapbl1', name: W.group }];
  const now = Date.now();
  s.battles = [
    { id: 'bt_uygula1', createdAt: now - 500, applied: true, appliedAt: now - 400, gameDate: '2031-03-12', mode: 'battle', summary: { outcome: 'decisive' },
      sides: [{ factions: [{ id: 'f_maviaa1', name: W.factionA }], units: [{ itemId: hidItem.id, lines: [{ category: 'infantry', lost: 40, killed: 10, wounded: 20, captured: 10 }] }] },
        { factions: [{ id: 'f_kirmz11', name: W.factionB }], units: [] }],
      basis: [{ itemId: hidItem.id }], conditions: {}, civilians: [{ casualties: 37 }] },
    { id: 'bt_deneme1', createdAt: now - 300, applied: false, mode: 'battle', sides: [{ factions: [{ id: 'f_maviaa1', name: 'Deneme Simülasyonu Ardıç' }] }, { factions: [] }] },
  ];
  s.prepared = [{ id: 'pr_kestan1', title: W.prepared, text: '', visibility: { mode: 'public' }, reveal: [] }];
  s.views = [{ id: 'vw_fesle01', name: W.view, lat: 33, lng: 35, zoom: 7 }];
  return { created, sid, A, d1, tD1, tD2, tO, login, s, pubItem, hidItem, round, gps: gpsUp.data.media, hid: hidUp.data.media,
    bPub, bAdmin, bCustom, bHidLink, bPubLink, bPinned };
}

// Dosyadaki base64 gorselleri: [{ mime, bytes }]
export function embedded(html) {
  return [...html.matchAll(/src="data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)"/g)].map((m) => ({ mime: m[1], bytes: Buffer.from(m[2], 'base64') }));
}
