// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 4 (cephe hizi) olcu betigi. Birlik sayilari ve
// catisma soyut oyun puanidir. Ag kullanmaz; diske yalniz --gecici klasorune (arazi dosemesi onbellegi, --sunucu ile gecici veri
// klasoru) yazar. Varsayilan olcu ayni surecte (sunucu acmaz); --sunucu gercek sunucuyu cocuk surecte acar (127.0.0.1, yedek kapali).
//
//   node tools/cephe-hiz.mjs [--aralik 0.08,0.15,0.6] [--ilerleme hayir|evet|ikisi] [--arazi kapali|sahte|ikisi]
//                            [--tekrar 1] [--gecici <klasor>] [--kok <depo koku>] [--json] [--sunucu --port <port> [--prof <klasor>]]
//                            [--yer ova|kiyi|beyrut|bogaz|enlem81|meridyen|meridyen-bati|enlem81-genis|ova-genis] [--demo]
// --prof: sunucu sureci node --cpu-prof ile kosar, profiller klasore yazilir
// --yer (SPEC-v27 2.5): cephenin yeri ve sahte yuksekligi (YERLER); verilmezse ova. --aralik verilmezse yerin kendi araligi.
// --demo (yalniz --sunucu): sunucuya once demo komitesi (tools/seed_demo.mjs) yazilir, cephe o komitede, dagnik demo ikonlarinin
// arasinda kurulur (Kriz Masasi girisiyle)
// --kok: olculecek kod (varsayilan bu agac; eski kodu olcmek icin 007d4fc kopyasinin koku, sunucu icin node_modules gerekir)
//
// Senaryo (v25 dogrulama-sayi-2, bolum 5): iki taraf, 10 turden 1.500'er birimlik iki ordu; her biri keep 'command' ve 0,8 km
// halkayla 120 parcaya bolunur; savas fronts { a, b } ile 120 x 120. --aralik iki ordu arasindaki boylam farki (derece):
// 0,08 yaklasik 7 km, 0,15 yaklasik 14 km, 0,6 yaklasik 55 km (temassiz). Olculenler:
//   arazi   terrainForBattle suresi (ms)       motor  iscideki motorun suresi (ms)
//   toplam  warRunner.prepare suresi (ms)      gecikme  olay dongusunun en buyuk gecikmesi (ms, monitorEventLoopDelay)
//   rapor   motor raporunun sha256'si (ilk 16 hane): eski ve yeni kodda ayni olmali. Kimlikler (newId) her kosuda rastgele
//           oldugu icin ozetten once olusturma sirasindaki konumlarina cevrilir (L0, F0, T0, I0, P0, S); arazi ozeti
//           anahtar sirasindan bagimsizdir (ciftlerin bitis sirasi doseme yuklemesine baglidir, motor sirayi okumaz)
// --arazi kapali: ag yok (fetch reddeder); sahte: dosemeler belirlenimci yukseklik isleviyle uretilir (ag yok, gercek arazi yolu).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { fileURLToPath, pathToFileURL } from 'node:url';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// ---------------------------------------------------------------- sahte doseme (ag yok)
function crc32(b) {
  let c = ~0;
  for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xEDB88320 : c >>> 1; }
  return ~c >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
// Belirlenimci yukseklik: tepeler ve vadiler; dogu kiyisinin otesi deniz (-40 m)
export const sahteYukseklik = (lat, lng) => (lng > 44 ? -40 : 650 + 300 * Math.sin(lat * 61) * Math.cos(lng * 47) + 80 * Math.sin(lng * 213));
// SPEC-v27 2: alcak kiyi (Hollanda, delta, bogaz). Her yerde pikselin yaklasik yuzde 60'i 0 m ve alti, yari dalga boyu 2 km:
// su karari ulke poligonuna kalir, kiyida ayni 0,001 derecelik hucreye kara ve deniz noktasi duser
export const alcakYukseklik = (lat, lng) => -2 + 6 * Math.sin(lat * 173) * Math.cos(lng * 151);
export function sahteDoseme(z, tx, ty, yukseklik = sahteYukseklik) {
  const raw = Buffer.alloc((256 * 3 + 1) * 256);
  for (let y = 0; y < 256; y++) {
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + (y + 0.5) / 256)) / 2 ** z))) * 180) / Math.PI;
    for (let x = 0; x < 256; x++) {
      const h = Math.max(0, yukseklik(lat, ((tx + (x + 0.5) / 256) / 2 ** z) * 360 - 180) + 32768);
      const o = y * 769 + 1 + x * 3;
      raw[o] = Math.floor(h / 256);
      raw[o + 1] = Math.floor(h % 256);
      raw[o + 2] = Math.floor((h % 1) * 256);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(256, 0);
  ihdr.writeUInt32BE(256, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// Uretilen PNG'ler surec boyunca saklanir (ayni yukseklik islevi icin): olcude "ag" aninda yanit verir, PNG cozme yine gercektir
const pngler = new WeakMap();
export function sahteFetch(yukseklik = sahteYukseklik) {
  if (!pngler.has(yukseklik)) pngler.set(yukseklik, new Map());
  const hazir = pngler.get(yukseklik);
  return async (url) => {
    const m = /terrarium\/(\d+)\/(\d+)\/(\d+)\.png$/.exec(String(url));
    if (!m) return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    if (!hazir.has(url)) hazir.set(url, sahteDoseme(Number(m[1]), Number(m[2]), Number(m[3]), yukseklik));
    const buf = hazir.get(url);
    return { status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
  };
}
export const agYok = async () => { throw new Error('ag yok (olcu betigi)'); };

// Kutudaki dosemeleri (z 11 ve yol denetiminin z 8'i) onceden uretir: canli sunucu olcusunde uretim suresi sayilmasin
export async function sahteIsit({ s, n, w, e }, yukseklik = sahteYukseklik) {
  const f = sahteFetch(yukseklik);
  for (const z of [11, 8]) {
    const k = 2 ** z;
    const tx = (lng) => Math.floor(((lng + 180) / 360) * k);
    const ty = (lat) => Math.floor(((1 - Math.asinh(Math.tan((Math.max(-85.05, Math.min(85.05, lat)) * Math.PI) / 180)) / Math.PI) / 2) * k);
    // 180. meridyeni kesen kutu: sutun sarar
    for (let x = tx(w); x <= tx(e); x++) for (let y = ty(n); y <= ty(s); y++) await f(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${((x % k) + k) % k}/${y}.png`);
  }
}

// SPEC-v27 2.5: olcu yerleri [enlem, boylam, varsayilan aralik (derece), yukseklik]. kiyi: Hazar kiyisi (sahte yukseklikte 44.
// boylamin dogusu deniz, cephenin yaklasik yarisi deniz); beyrut: demo komitesinin kiyisi; bogaz: Istanbul Bogazi; alcak
// yukseklikte su karari ulke poligonuna kalir. enlem81: Franz Josef Arazisi (yaklasik yarisi deniz); meridyen: Fiji, 180.
// meridyenin 0,04 derece batisi, ikinci ordu meridyenin otesinde; meridyen-bati: Aleut acigi. Besinci deger (varsa) bolme halkasi
// (spreadKm, varsayilan 0,8), altinci (varsa) dogrudan ates menzili (km; piyade, tank ve tanksavarin rangeKm'i). SPEC-v27 2.9 (genis
// kume): enlem81-genis 81 enlemde 2,9 km halkayla yaklasik 54 x 58 km dagnik cephe (v27 esdegerliginin 951. senaryosu); ova-genis
// 10 km halkayla yaklasik 195 x 195 km, 60 km menzille (yakin cift sayisi 81 enlemdekiyle ayni boyda). Dogrulama gecis 2'nin
// yerleri (384'ten cok farkli doseme): k81-80 81 enlemde 74 x 81 km (499 doseme), k81-100 92 x 101 km (763), k81-120 80 enlemde
// 112 x 122 km (878), ova-400 386 x 387 km
export const YERLER = {
  ova: [39.0, 35.0, 0.08, 'sahte'],
  kiyi: [40.0, 49.45, 0.08, 'sahte'],
  beyrut: [33.72, 35.42, 0.08, 'alcak'],
  bogaz: [41.05, 29.0, 0.06, 'alcak'],
  enlem81: [81.0, 57.25, 0.3, 'sahte'],
  meridyen: [-16.8, 179.96, 0.07, 'alcak'],
  'meridyen-bati': [52.0, -179.97, 0.11, 'alcak'],
  'enlem81-genis': [81.0, 57.25, 0.3, 'sahte', 2.9],
  'ova-genis': [39.0, 35.0, 0.08, 'sahte', 10, 60],
  'k81-80': [81.0, 50.0, 0.35, 'sahte', 4, 30],
  'k81-100': [81.0, 50.0, 0.4, 'sahte', 5, 40],
  'k81-120': [80.0, 40.0, 0.5, 'sahte', 6, 60],
  'ova-400': [39.0, 35.0, 0.15, 'sahte', 20, 120],
};
export const yayilimOf = (yer) => YERLER[yer][4] || 0.8;
export const menzilOf = (yer) => YERLER[yer][5] || null;
export const yukseklikOf = (ad) => (ad === 'alcak' ? alcakYukseklik : sahteYukseklik);

// ---------------------------------------------------------------- senaryo
// Ordunun birlik cesitleri (10), dogrudan ve dolayli ates, hava savunma karisik
export const ORDU_TURLERI = [
  { category: 'infantry' }, { category: 'tank' }, { category: 'artillery', rangeKm: 40 }, { category: 'atgm' },
  { category: 'rocket_artillery', rangeKm: 90 }, { category: 'aa_gun', targets: { infantry: 0.4, vehicle: 0.2, air: 1, sea: 0 }, rangeKm: 18 },
  { category: 'sam', rangeKm: 60 }, { category: 'infantry' }, { category: 'tank', rangeKm: 4 }, { category: 'artillery', rangeKm: 25 },
];
// menzil (km) verilirse dogrudan ates eden turlerin (piyade, tank, tanksavar) menzili: genis cephede yakin cift cok olsun
export const turlerOf = (menzil = null) => (menzil ? ORDU_TURLERI.map((t) => (['infantry', 'tank', 'atgm'].includes(t.category) ? { ...t, rangeKm: menzil } : t)) : ORDU_TURLERI);

// kok: modullerin okunacagi depo koku (eski kodla karsilastirmada baska kopya). Donen { s, admin, op, ops }
export async function cepheKur({ kok = KOK, aralik = 0.08, parca = 120, birim = 1500, ilerleme = false, enlem = 39.0, boylam = 35.0, seed = 7, yayilim = 0.8, menzil = null } = {}) {
  const ops = await import(pathToFileURL(path.join(kok, 'server', 'ops.js')).href);
  const { unitStamp } = await import(pathToFileURL(path.join(kok, 'shared', 'units-split.js')).href);
  const admin = ops.makeProfile({ username: 'masa', role: 'admin', passHash: 'x' });
  const s = ops.newSessionData({ name: 'Cephe olcusu', admin });
  const run = (kind, payload = {}) => ops.applyOp(s, admin, { kind, ...payload }).data;
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const turler = turlerOf(menzil).map((t, i) => run('unitType:create', { unitType: { name: `Tür ${i + 1}`, ...t } }).unitType);
  const ordu = (f, ad, lng) => {
    const it = run('item:create', { item: {
      type: 'marker', layerId: layer.id, title: ad, factionId: f.id, geometry: { type: 'Point', coordinates: [lng, enlem] },
      forces: turler.map((t) => ({ typeId: t.id, count: birim })),
    } }).item;
    const cur = s.items.find((x) => x.id === it.id);
    run('unit:split', {
      id: it.id, rest: 'main', keep: 'command', spreadKm: yayilim, rows: [{ count: parca, pattern: '{ad} {n}', mode: 'equal' }],
      command: { level: 'army' }, expect: unitStamp(cur, s.layers.find((l) => l.id === cur.layerId)),
    });
    return it.id;
  };
  const a = ordu(fa, 'Kuzey Ordusu', boylam);
  const b = ordu(fb, 'Güney Ordusu', boylam + aralik);
  const yan = (cmd) => s.items.filter((x) => x.commandId === cmd).map((x) => x.id);
  const op = { kind: 'battle:simulate', sideA: yan(a), sideB: yan(b), fronts: { a, b }, rounds: 6, seed, ...(ilerleme ? { advance: true } : {}) };
  return { s, admin, op, ops };
}

const sha = (v) => crypto.createHash('sha256').update(typeof v === 'string' ? v : JSON.stringify(v)).digest('hex').slice(0, 16);

// Kosudan kosuya rastgele kimlikleri olusturma sirasindaki konumlarina cevirir: iki kosunun (eski ve yeni kod) ozeti karsilastirilabilir
export function kimlikSiz(s) {
  const map = new Map();
  if (s.id) map.set(s.id, 'S');
  for (const [k, list] of [['L', s.layers], ['F', s.factions], ['T', s.unitTypes], ['I', s.items], ['P', s.profiles]]) {
    (list || []).forEach((x, i) => { if (x && x.id) map.set(x.id, `${k}${i}`); });
  }
  const ids = [...map.keys()].sort((x, y) => y.length - x.length);
  const re = ids.length ? new RegExp(ids.map((x) => x.replace(/[^A-Za-z0-9_]/g, '\\$&')).join('|'), 'g') : null;
  return (json) => (re ? json.replace(re, (m) => map.get(m)) : json);
}
// Anahtarlar once kimliksiz bicime cevrilir, sonra siralanir (rastgele kimligin sirasi kosudan kosuya degisir)
const sirali = (o, norm) => JSON.stringify(Object.keys(o).map((k) => [norm(k), o[k]]).sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0)));

// Tek olcum: warRunner.prepare ile (gercek motor iscide), arazi modulu createTerrain. Donen olcu nesnesi
export async function olc({ kok = KOK, aralik, ilerleme, arazi = 'kapali', gecici, seed = 7, yer = 'ova' }) {
  const [enlem, boylam, , yk] = YERLER[yer];
  const { s, op } = await cepheKur({ kok, aralik, ilerleme, seed, enlem, boylam, yayilim: yayilimOf(yer), menzil: menzilOf(yer) });
  const terrainMod = await import(pathToFileURL(path.join(kok, 'server', 'terrain.js')).href);
  const combat = await import(pathToFileURL(path.join(kok, 'shared', 'combat.js')).href);
  const bt = await import(pathToFileURL(path.join(kok, 'server', 'battle-terrain.js')).href);
  const { createWarRunner } = await import(pathToFileURL(path.join(kok, 'server', 'war-runner.js')).href);
  const dataDir = path.join(gecici, arazi);
  fs.mkdirSync(dataDir, { recursive: true });
  const T = terrainMod.createTerrain({ dataDir, fetchImpl: arazi === 'sahte' ? sahteFetch(yukseklikOf(yk)) : agYok });
  const engine = {
    simulateBattle: combat.simulateBattle, pairTerrain: T.pairTerrain, pathWater: T.pathWater, landRoute: T.landRoute,
    farPair: T.farPair, pointTerrain: T.pointTerrain, ...(T.pairMany ? { pairMany: T.pairMany } : {}),
  };
  const opsMod = await import(pathToFileURL(path.join(kok, 'server', 'ops.js')).href);
  if (arazi === 'sahte') { // dosemeler onceden: olcu indirme ve PNG cozme suresini degil arazi hesabini gosterir
    const sides = opsMod.battleSides(s, op);
    await bt.terrainForBattle({ a: sides.a.slice(0, 1), b: sides.b.slice(0, 1) }, T.pairTerrain);
  }
  let araziMs = 0;
  let terrainJson = '';
  const sarili = async (...args) => {
    const t0 = performance.now();
    const out = await bt.terrainForBattle(...args);
    araziMs = performance.now() - t0;
    terrainJson = JSON.stringify(out);
    return out;
  };
  const runner = createWarRunner();
  const ctx = {};
  const h = monitorEventLoopDelay({ resolution: 5 });
  h.enable();
  const t0 = performance.now();
  await runner.prepare({ s, sid: 'olcu', op, ctx, war: engine, terrainForBattle: sarili });
  const toplamMs = performance.now() - t0;
  h.disable();
  if (typeof ctx.simulate !== 'function') throw new Error('motor raporu yok');
  const sides = opsMod.battleSides(s, op, ctx);
  const input = opsMod.battleInput(s, op, sides, ctx);
  const report = ctx.simulate(input);
  const ciftler = JSON.parse(terrainJson || '{}');
  return {
    aralik, ilerleme: !!ilerleme, arazi,
    araziMs: Math.round(araziMs), motorMs: Math.round(toplamMs - araziMs), toplamMs: Math.round(toplamMs),
    gecikmeMs: Math.round(h.max / 1e6),
    ciftler: Object.keys(ciftler).length, araziVar: Object.values(ciftler).filter((x) => x && x.available).length,
    deniz: Math.round((100 * Object.values(ciftler).filter((x) => x && x.waterA).length) / Math.max(1, Object.keys(ciftler).length)), // A ucu suda olan cift yuzdesi
    yuruyus: Array.isArray(report.moves) ? report.moves.length : 0,
    rapor: sha(kimlikSiz(s)(JSON.stringify(report))), arazi_: sha(sirali(ciftler, kimlikSiz(s))),
  };
}

// Canli sunucu olcusu (--sunucu): gercek sunucu ayri bir cocuk surecte (--sunucu-cocuk; 127.0.0.1, --port, gecici veri klasoru,
// yedek kapali, ag yok ya da sahte doseme). Bu surec Kriz Masasi olarak soketten senaryoyu kurar ve battle:simulate yollar.
// gecikme cocuk surecin, yani yalniz sunucunun olay dongusunun en buyuk gecikmesidir (istemcinin rapor ayristirmasi sayilmaz).
export async function olcSunucu({ kok = KOK, aralik, ilerleme, arazi = 'kapali', gecici, port, prof = null, yer = 'ova', demo = false }) {
  const { fork, spawnSync } = await import('node:child_process');
  const { unitStamp } = await import(pathToFileURL(path.join(kok, 'shared', 'units-split.js')).href);
  const { io: ioc } = await import('socket.io-client');
  const [enlem, boylam] = YERLER[yer];
  const child = fork(fileURLToPath(import.meta.url), ['--sunucu-cocuk', '--kok', kok, '--arazi', arazi, '--port', String(port || 0), '--gecici', gecici, '--yer', yer], {
    env: { ...process.env, NOMOS_BACKUP_DIR: 'off' }, stdio: ['ignore', 'inherit', 'inherit', 'ipc'],
    ...(prof ? { execArgv: ['--cpu-prof', '--cpu-prof-dir', prof] } : {}),
  });
  const bekle = (tip) => new Promise((resolve, reject) => {
    const on = (m) => { if (m && m.tip === tip) { child.off('message', on); resolve(m); } };
    child.on('message', on);
    child.once('exit', (code) => reject(new Error(`sunucu sureci kapandi (${code})`)));
  });
  const hazir = await bekle('hazir');
  const base = `http://127.0.0.1:${hazir.port}`;
  let sock = null;
  try {
    let created;
    if (demo) { // demo komitesi (tools/seed_demo.mjs) ve onun Kriz Masasi girisi
      const seed = spawnSync(process.execPath, [path.join(KOK, 'tools', 'seed', 'seed_demo.mjs'), base], { encoding: 'utf8', env: { ...process.env, NOMOS_BACKUP_DIR: 'off' } });
      const kod = /kod \/ code = (\S+)/.exec(seed.stdout || '');
      if (seed.status !== 0 || !kod) throw new Error(`demo kurulamadi: ${seed.stderr || seed.stdout}`);
      const res = await fetch(`${base}/api/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: kod[1], username: 'kriz_masasi', password: 'demo-admin-2026' }) });
      created = await res.json();
      if (!res.ok) throw new Error(created.error);
    } else {
      const res = await fetch(`${base}/api/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'Cephe olcusu', adminUsername: 'masa', adminPassword: 'olcu-sifre-1234' }) });
      created = await res.json();
      if (!res.ok) throw new Error(created.error);
    }
    sock = await new Promise((resolve, reject) => {
      const c = ioc(base, { auth: { token: created.token }, query: { zt: created.token }, transports: ['websocket'], reconnection: false, forceNew: true });
      c.once('state', () => resolve(c));
      c.once('connect_error', reject);
    });
    const ok = async (kind, payload = {}) => {
      const r = await new Promise((resolve) => { sock.emit('op', { kind, ...payload }, resolve); });
      if (!r || r.ok !== true) throw new Error(`${kind}: ${r && r.error}`);
      return r.data;
    };
    const layer = (await ok('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    const fa = (await ok('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } })).faction;
    const fb = (await ok('faction:create', { faction: { name: 'Güney', color: '#c2410c' } })).faction;
    await ok('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
    const turler = [];
    for (const [i, t] of turlerOf(menzilOf(yer)).entries()) turler.push((await ok('unitType:create', { unitType: { name: `Tür ${i + 1}`, ...t } })).unitType);
    const ordu = async (f, ad, lng) => {
      const it = (await ok('item:create', { item: {
        type: 'marker', layerId: layer.id, title: ad, factionId: f.id, geometry: { type: 'Point', coordinates: [lng, enlem] },
        forces: turler.map((t) => ({ typeId: t.id, count: 1500 })),
      } })).item;
      const r = await ok('unit:split', {
        id: it.id, rest: 'main', keep: 'command', spreadKm: yayilimOf(yer), rows: [{ count: 120, pattern: '{ad} {n}', mode: 'equal' }],
        command: { level: 'army' }, expect: unitStamp(it, layer),
      });
      return { id: it.id, parts: r.ids.filter((x) => x !== it.id) };
    };
    const A = await ordu(fa, 'Kuzey Ordusu', boylam);
    const B = await ordu(fb, 'Güney Ordusu', boylam + aralik);
    const basladi = bekle('basladi');
    child.send('basla');
    await basladi;
    const t0 = performance.now();
    const rep = await ok('battle:simulate', { sideA: A.parts, sideB: B.parts, fronts: { a: A.id, b: B.id }, rounds: 6, seed: 7, ...(ilerleme ? { advance: true } : {}) });
    const toplamMs = performance.now() - t0;
    const gecikme = bekle('gecikme');
    child.send('bitir');
    const { ms, bosluk } = await gecikme;
    const battle = rep.battle || rep;
    return {
      yer, demo: !!demo,
      aralik, ilerleme: !!ilerleme, arazi, sunucu: true, toplamMs: Math.round(toplamMs), gecikmeMs: Math.round(ms), bosluk,
      yuruyus: Array.isArray(battle.moves) ? battle.moves.length : 0, birlikA: A.parts.length, birlikB: B.parts.length,
    };
  } finally {
    if (sock) sock.disconnect();
    const kapandi = new Promise((resolve) => { child.once('exit', resolve); });
    child.send('kapat');
    await kapandi;
  }
}

// Cocuk surec: sunucuyu acar, olcu isteklerini IPC ile alir
async function sunucuCocuk() {
  process.env.NOMOS_BACKUP_DIR = 'off';
  const kok = path.resolve(argv('kok', KOK));
  const arazi = argv('arazi', 'kapali');
  const gecici = path.resolve(argv('gecici', os.tmpdir()));
  const { startServer } = await import(pathToFileURL(path.join(kok, 'server', 'index.js')).href);
  const dataDir = path.join(gecici, `sunucu-${arazi}-${process.pid}-${Date.now()}`);
  fs.mkdirSync(dataDir, { recursive: true });
  const [enlem, boylam, , yk] = YERLER[argv('yer', 'ova')];
  const yukseklik = yukseklikOf(yk);
  const genis = Math.max(1, yayilimOf(argv('yer', 'ova')) / 2.9); // genis yerlerde (SPEC-v27 2.9) isitilan kutu da genis
  const dLng = (0.85 * genis) / Math.max(0.1, Math.cos((enlem * Math.PI) / 180));
  if (arazi === 'sahte') await sahteIsit({ s: enlem - 0.7 * genis, n: enlem + 0.7 * genis, w: boylam - dLng, e: boylam + dLng + 0.3 }, yukseklik);
  const srv = await startServer({
    port: Number(argv('port', 0)) || 0, host: '127.0.0.1', dataDir, quiet: true, backupIntervalMs: 0, localBackup: false,
    idleSweepMs: 0, mediaSweepMs: 0, fetchImpl: arazi === 'sahte' ? sahteFetch(yukseklik) : agYok,
  });
  const h = monitorEventLoopDelay({ resolution: 5 });
  // Bosluklar: olay dongusunun 40 ms'den uzun tutuldugu anlar (olcu basindan ms, sure ms); tani icin, --json ciktisinda
  let bosluk = [];
  let t0 = 0;
  let son = 0;
  let saat = null;
  process.on('message', (m) => {
    if (m === 'basla') {
      h.reset(); h.enable();
      bosluk = []; t0 = performance.now(); son = t0;
      saat = setInterval(() => { const t = performance.now(); if (t - son > 40) bosluk.push([Math.round(son - t0), Math.round(t - son)]); son = t; }, 2);
      process.send({ tip: 'basladi' });
    }
    if (m === 'bitir') { h.disable(); clearInterval(saat); process.send({ tip: 'gecikme', ms: h.max / 1e6, bosluk }); }
    if (m === 'kapat') {
      srv.close().catch(() => {}).finally(() => {
        fs.rmSync(dataDir, { recursive: true, force: true });
        process.exit(0);
      });
    }
  });
  process.send({ tip: 'hazir', port: srv.port });
}

function argv(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

async function main() {
  const yer = argv('yer', 'ova');
  if (!YERLER[yer]) throw new Error(`bilinmeyen yer: ${yer} (${Object.keys(YERLER).join(', ')})`);
  const demo = process.argv.includes('--demo');
  const araliklar = String(argv('aralik', yer === 'ova' ? '0.08,0.15,0.6' : String(YERLER[yer][2]))).split(',').map(Number).filter((x) => x > 0);
  const il = argv('ilerleme', 'ikisi');
  const ilerlemeler = il === 'ikisi' ? [false, true] : [il === 'evet'];
  const ar = argv('arazi', 'ikisi');
  const araziler = ar === 'ikisi' ? ['kapali', 'sahte'] : [ar];
  const tekrar = Math.max(1, Number(argv('tekrar', 1)) || 1);
  const gecici = path.resolve(argv('gecici', path.join(os.tmpdir(), `nomos-cephe-hiz-${process.pid}`)));
  const kok = path.resolve(argv('kok', KOK));
  const json = process.argv.includes('--json');
  const sunucu = process.argv.includes('--sunucu');
  const port = Number(argv('port', 0)) || 0;
  const prof = argv('prof', null) ? path.resolve(argv('prof', null)) : null; // --sunucu --prof <klasor>: sunucu sureci node --cpu-prof ile
  const sonuc = [];
  for (const arazi of araziler) {
    for (const ilerleme of ilerlemeler) {
      for (const aralik of araliklar) {
        for (let k = 0; k < tekrar; k++) {
          const r = sunucu ? await olcSunucu({ kok, aralik, ilerleme, arazi, gecici, port, prof, yer, demo }) : await olc({ kok, aralik, ilerleme, arazi, gecici, yer });
          sonuc.push(r);
          if (!json && sunucu) {
            console.log(`sunucu ${yer}${demo ? '+demo' : ''} ${arazi.padEnd(6)} ${ilerleme ? 'ilerlemeli ' : 'ilerlemesiz'} ${String(aralik).padEnd(5)} toplam ${String(r.toplamMs).padStart(6)} ms  gecikme ${String(r.gecikmeMs).padStart(4)} ms  ${r.birlikA} x ${r.birlikB}  yuruyus ${r.yuruyus}  bosluk ${JSON.stringify(r.bosluk)}`);
          } else if (!json) {
            console.log(`${yer} deniz %${r.deniz} ${arazi.padEnd(6)} ${ilerleme ? 'ilerlemeli ' : 'ilerlemesiz'} ${String(aralik).padEnd(5)} arazi ${String(r.araziMs).padStart(6)} ms  motor ${String(r.motorMs).padStart(6)} ms  toplam ${String(r.toplamMs).padStart(6)} ms  gecikme ${String(r.gecikmeMs).padStart(4)} ms  cift ${r.ciftler} (veri ${r.araziVar})  yuruyus ${r.yuruyus}  rapor ${r.rapor}  arazi ${r.arazi_}`);
          }
        }
      }
    }
  }
  if (json) console.log(JSON.stringify(sonuc, null, 1));
  if (!process.argv.includes('--gecici')) fs.rmSync(gecici, { recursive: true, force: true });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  (process.argv.includes('--sunucu-cocuk') ? sunucuCocuk() : main()).catch((e) => { console.error(e); process.exit(1); });
}
