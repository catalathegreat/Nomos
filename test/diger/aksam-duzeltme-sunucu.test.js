// Aksam denetimi duzeltmeleri, sunucu kolu (docs/denetim/aksam-2026-11-09): SUNUCU-2 (bellekten cikarilmis komite
// yeniden yuklenemeyip recover dosyayi devralmazsa hafif kayit, jetonlar ve kod geri konur) ve DELEGE-1 (tur
// karsilastirmasi alan basina iki tam dizge kurmaz; sonuc eski stableJson karsilastirmasiyla birebir ayni).
// Kurgusal Model BM kriz haritasi oyunu; zararsiz bir oyun sunucusunun bellek ve performans testleri.
// Veri klasorleri os.tmpdir() altinda gecicidir; ag kullanilmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = (p = 'nomos-aksam-duz-') => fs.mkdtempSync(path.join(os.tmpdir(), p));
// Varsayilan veri klasoru hicbir yolda gercek komite verisine dusmesin
process.env.NOMOS_DATA_DIR = tmp('nomos-aksam-duz-env-');
process.on('exit', () => { try { fs.rmSync(process.env.NOMOS_DATA_DIR, { recursive: true, force: true }); } catch { /* kilitli olabilir */ } });

const { createDb } = await import('../../server/db.js');
const { newSessionData } = await import('../../server/ops.js');
const { hashPasswordSync, issueToken } = await import('../../server/auth.js');
const { compareRounds, COMPARE_ROWS_MAX } = await import('../../server/bulletins.js');

const ADMIN_PW = 'aksam-duz-26';
const IDLE = 30;
const later = (min = IDLE + 1) => Date.now() + min * 60 * 1000;
const pt = (lng, lat = 39) => ({ type: 'Point', coordinates: [lng, lat] });

// ================================================================ SUNUCU-2

async function withDb(opts, fn) {
  const dataDir = tmp('nomos-aksam-duz-db-');
  try {
    const seed = createDb(dataDir);
    seed.load();
    const admin = {
      id: 'p_masa000001', username: 'masa', passHash: hashPasswordSync(ADMIN_PW), role: 'admin', displayName: 'Kriz Masası',
    };
    const s = newSessionData({ name: 'Db Komitesi', admin });
    s.layers.push({ id: 'l_katman00001', name: 'Katman', nameEn: '', order: 0, visibility: { mode: 'public' } });
    for (let i = 0; i < 3; i++) {
      s.items.push({ id: `i_oge0000000${i}`, type: 'marker', layerId: 'l_katman00001', title: `Öğe ${i}`, geometry: pt(30 + i) });
    }
    const token = issueToken(s, admin.id);
    seed.add(s);
    await seed.flush();
    const db = createDb(dataDir, { idleUnloadMin: IDLE, ...opts });
    db.load();
    await fn({ db, sid: s.id, code: s.code, token, dataDir });
    await db.stopIdleUnload();
    await db.flush();
  } finally {
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
}

// Bozuk dosyada recover devralamadi: komite gorunur kalir (sayim, hafif kayit), dosya yerinde ve dokunulmamis;
// dosya duzelince ayni komite kodla, jetonla ve kimlikle geri gelir
function assertStaysUnloadedThenRecovers(db, { sid, code, token, dataDir }, before) {
  const file = path.join(dataDir, 'sessions', `${sid}.json`);
  fs.writeFileSync(file, '{ bozuk');
  assert.equal(db.get(sid), null, 'ayristirilamayan dosya yuklenmez');
  assert.equal(db.count(), 1, 'komite sayimdan dusmez');
  assert.deepEqual(db.idleStats(), { loaded: 0, unloaded: 1 }, 'hafif kayit geri kondu');
  assert.equal(db.getByCode(code), null);
  assert.equal(db.resolveToken(token), null);
  assert.equal(fs.readFileSync(file, 'utf8'), '{ bozuk', 'dosyaya dokunulmadi');
  assert.ok(!fs.readdirSync(path.join(dataDir, 'sessions')).some((n) => n.includes('.bozuk-')), 'kenara alinmadi');
  // ikinci erisim de yeniden dener (hafif kayit hala orada)
  assert.equal(db.get(sid), null);
  assert.equal(db.count(), 1);

  fs.writeFileSync(file, JSON.stringify(before));
  const back = db.getByCode(code);
  assert.ok(back, 'dosya duzelince kodla geri gelir');
  assert.equal(back.id, sid);
  assert.deepStrictEqual(back, before);
  assert.equal(db.resolveToken(token).session.id, sid, 'jeton geri gelir');
  assert.deepEqual(db.idleStats(), { loaded: 1, unloaded: 0 });
  assert.equal(db.count(), 1);
}

test('aksam-duzeltme SUNUCU-2: kilit kaybinda bozuk dosya: hafif kayit, jeton ve kod kalir; dosya duzelince geri gelir', async () => {
  let canWrite = true;
  await withDb({ canWrite: () => canWrite }, async (ctx) => {
    const before = JSON.parse(JSON.stringify(ctx.db.get(ctx.sid)));
    assert.equal(await ctx.db.unloadIdle(later()), 1);
    canWrite = false;
    assertStaysUnloadedThenRecovers(ctx.db, ctx, before);
  });
});

test('aksam-duzeltme SUNUCU-2: kenara alma (rename) duserse de komite gorunur kalir ve sonra geri gelir', async () => {
  let failAside = true;
  const faults = { recoverAside: () => { if (failAside) throw Object.assign(new Error('EBUSY benzetimi'), { code: 'EBUSY' }); } };
  await withDb({ faults }, async (ctx) => {
    const before = JSON.parse(JSON.stringify(ctx.db.get(ctx.sid)));
    assert.equal(await ctx.db.unloadIdle(later()), 1);
    assertStaysUnloadedThenRecovers(ctx.db, ctx, before);
    failAside = false;
  });
});

test('aksam-duzeltme SUNUCU-2: kilit bizdeyken bozuk dosya eskisi gibi kenara alinir; yedek yoksa komite kalkar', async () => {
  await withDb({}, async ({ db, sid, code, dataDir }) => {
    assert.equal(await db.unloadIdle(later()), 1);
    const file = path.join(dataDir, 'sessions', `${sid}.json`);
    fs.writeFileSync(file, '{ bozuk');
    assert.equal(db.getByCode(code), null);
    assert.ok(fs.readdirSync(path.join(dataDir, 'sessions')).some((n) => n.startsWith(`${sid}.json.bozuk-`)), 'bozuk dosya kenarda');
    assert.equal(db.count(), 0, 'acilistaki gibi: yedeksiz bozuk komite yuklenmez');
  });
});

// ================================================================ DELEGE-1

// Eski uygulama (duzeltme oncesi bulletins.js): alan basina iki taraf stableJson
function refStableJson(v) {
  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
  if (Array.isArray(v)) return `[${v.map(refStableJson).join(',')}]`;
  if (isObj(v)) return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${refStableJson(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}
function refChangedFields(a, b) {
  const out = [];
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (k === 'updatedAt') continue;
    if (refStableJson(a[k]) !== refStableJson(b[k])) out.push(k);
  }
  return out.sort();
}

// Tekrarlanabilir rastgele sayi (mulberry32)
function rng(seed) {
  let t = seed >>> 0;
  return () => {
    t = (t + 0x6D2B79F5) >>> 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

const LEAVES = [null, undefined, 0, -0, 1, 1.5, NaN, Infinity, -Infinity, '', 'a', 'null', '0', true, false, '[]', '{}'];
function randValue(r, depth = 0) {
  const p = r();
  if (depth > 3 || p < 0.45) return LEAVES[Math.floor(r() * LEAVES.length)];
  if (p < 0.72) {
    const n = Math.floor(r() * 4);
    const arr = [];
    for (let i = 0; i < n; i++) arr.push(randValue(r, depth + 1));
    if (r() < 0.15) arr.length += 1; // sonda bos yer (seyrek dizi)
    if (r() < 0.1 && arr.length) delete arr[0];
    return arr;
  }
  const o = {};
  const n = Math.floor(r() * 4);
  for (let i = 0; i < n; i++) o[['x', 'y', 'constructor', 'toString', 'k'][Math.floor(r() * 5)]] = randValue(r, depth + 1);
  return o;
}

// Kopya: anahtar sirasi karisir, ara sira esdeger (null/undefined, NaN/null, -0/0) ya da gercek bir fark
function mutate(v, r) {
  if (Array.isArray(v)) {
    const out = new Array(v.length);
    for (let i = 0; i < v.length; i++) if (i in v) out[i] = mutate(v[i], r);
    if (r() < 0.05) out.push(1);
    if (r() < 0.05 && !out.length) out.length = 1;
    return out;
  }
  if (v && typeof v === 'object') {
    const keys = Object.keys(v);
    for (let i = keys.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [keys[i], keys[j]] = [keys[j], keys[i]]; }
    const out = {};
    for (const k of keys) {
      if (v[k] === undefined && r() < 0.5) continue; // undefined alan yok sayilir
      out[k] = mutate(v[k], r);
    }
    if (r() < 0.05) out.z = undefined;
    if (r() < 0.04) out.k = 2;
    return out;
  }
  const p = r();
  if (v === null && p < 0.3) return undefined;
  if (v === undefined && p < 0.3) return null;
  if (Number.isNaN(v) && p < 0.3) return null;
  if (Object.is(v, 0) && p < 0.3) return -0;
  if (p > 0.97) return 'fark';
  return v;
}

test('aksam-duzeltme DELEGE-1: degisen alan listesi eski stableJson karsilastirmasiyla birebir ayni (rastgele 4000 cift)', () => {
  const r = rng(20261109);
  let diff = 0;
  let same = 0;
  for (let n = 0; n < 4000; n++) {
    const a = { id: 'i_1', type: 'marker', updatedAt: 1 };
    for (const f of ['f0', 'f1', 'f2', 'geometry', 'forces']) if (r() < 0.8) a[f] = randValue(r);
    const b = mutate(a, r);
    b.id = 'i_1';
    b.updatedAt = 2;
    const want = refChangedFields(a, b);
    const got = compareRounds({ items: [a], layers: [] }, { items: [b], layers: [] }).items.changed;
    assert.deepEqual(got.rows.length ? got.rows[0].fields : [], want, `${n}: ${refStableJson(a)} / ${refStableJson(b)}`);
    assert.equal(got.total, want.length ? 1 : 0);
    // ulke farki da ayni yoldan
    const ca = { name: 'A', extra: a.f0 };
    const cb = { name: 'A', extra: b.f0 };
    const gotC = compareRounds({ countries: { TR: ca } }, { countries: { TR: cb } }).countries.changed;
    assert.deepEqual(gotC.rows.length ? gotC.rows[0].fields : [], refChangedFields(ca, cb));
    if (want.length) diff++; else same++;
  }
  assert.ok(diff > 300 && same > 300, `iki yon de denendi (fark ${diff}, ayni ${same})`);
  // elle secilmis sinirlar
  const cases = [
    [[1, , 3], [1, undefined, 3]], [[,], []], [[], [,]], [[undefined], [null]], [{ a: undefined }, {}], [{ constructor: 1 }, {}],
    [{}, { constructor: 1 }], [NaN, null], [-0, 0], ['1', 1], [[1], { 0: 1 }], [{}, []], [null, {}], [[[]], [[null]]],
  ];
  for (const [x, y] of cases) {
    const got = compareRounds({ items: [{ id: 'i_1', v: x }] }, { items: [{ id: 'i_1', v: y }] }).items.changed.total;
    assert.equal(got, refStableJson(x) === refStableJson(y) ? 0 : 1, `${refStableJson(x)} / ${refStableJson(y)}`);
  }
});

// Kapasiteye yakin bir tur cifti: diskten okunmus gibi (iki ayri JSON.parse, ortak referans yok), yuzde 1 degisik
function bigPair(itemCount, pointsPerItem) {
  const r = rng(7);
  const items = [];
  for (let i = 0; i < itemCount; i++) {
    const ring = [];
    for (let j = 0; j < pointsPerItem; j++) ring.push([Math.round(r() * 3600000) / 10000, Math.round(r() * 1800000) / 10000]);
    ring.push(ring[0]);
    items.push({
      id: `i_${String(i).padStart(10, '0')}`, type: 'polygon', layerId: 'l_katman00001', title: `Bolge ${i}`, titleEn: '',
      geometry: { type: 'Polygon', coordinates: [ring] }, style: { color: '#888888', weight: 2 }, updatedAt: 1,
    });
  }
  const base = { layers: [{ id: 'l_katman00001', name: 'Katman' }], items, countries: {}, battles: [] };
  const text = JSON.stringify(base);
  const A = JSON.parse(text);
  const B = JSON.parse(text);
  for (let i = 0; i < itemCount; i += 100) {
    B.items[i].geometry.coordinates[0][Math.floor(pointsPerItem / 2)][0] += 0.5; // degisen geometri (orta nokta)
    if (i % 300 === 0) B.items[i].title += ' (yeni)';
  }
  for (const it of B.items) it.updatedAt = 2;
  return { A, B };
}

function refCompareItems(A, B) {
  const byId = new Map(A.items.map((i) => [i.id, i]));
  const out = [];
  for (const it of B.items) {
    const fields = refChangedFields(byId.get(it.id), it);
    if (fields.length) out.push({ id: it.id, fields });
  }
  return out;
}

test('aksam-duzeltme DELEGE-1: buyuk tur ciftinde karsilastirma eskisinden en az iki kat hizli ve sonuc ayni', () => {
  const { A, B } = bigPair(6000, 100);
  // isinma (JIT) iki yol icin de
  compareRounds({ items: A.items.slice(0, 200) }, { items: B.items.slice(0, 200) });
  refCompareItems({ items: A.items.slice(0, 200) }, { items: B.items.slice(0, 200) });

  // iki olcumun kucugu (paralel test yukunde gurultu azalsin)
  let want = null;
  let got = null;
  let refMs = Infinity;
  let newMs = Infinity;
  for (let k = 0; k < 2; k++) {
    let t = performance.now();
    want = refCompareItems(A, B);
    refMs = Math.min(refMs, performance.now() - t);
    t = performance.now();
    got = compareRounds(A, B);
    newMs = Math.min(newMs, performance.now() - t);
  }

  assert.equal(got.items.changed.total, want.length);
  assert.equal(want.length, 60);
  assert.deepEqual(got.items.changed.rows.map((x) => ({ id: x.id, fields: x.fields })), want.slice(0, COMPARE_ROWS_MAX));
  assert.deepEqual(got.items.changed.rows.find((x) => x.id === 'i_0000000000').fields, ['geometry', 'title']);
  assert.equal(got.items.added.total, 0);
  assert.equal(got.items.removed.total, 0);
  console.log(`[DELEGE-1] 6000 oge x 100 nokta: eski ${refMs.toFixed(0)} ms, yeni ${newMs.toFixed(0)} ms`);
  assert.ok(newMs * 2 < refMs, `yeni ${newMs.toFixed(0)} ms, eski ${refMs.toFixed(0)} ms`);
});
