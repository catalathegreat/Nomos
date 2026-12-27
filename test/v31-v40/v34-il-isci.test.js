// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v34 il aktarma iscisi: hesap tarayicida modul
// iscisinde (public/js/province-transfer-worker.js), sayfa donmaz. Sinananlar:
//  - isciye giden yalin girdi (transferArgs: yalniz hesaba girebilecek taraflar) dogrudan cagriyla birebir ayni sonucu verir;
//  - gercek isci dosyasi (worker_threads kabugu, test/il-isci-kabuk.mjs) turf'u modul olarak yukler, sonuc birebir ayni;
//  - istemci (province-transfer-client.js): Worker yoksa ana iste; en son istek kazanir; isci duserse, hazir demezse ya da
//    hic cevap vermezse ana iste ayni sonuc; pencere kapaninca bekleyen istek kesilir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Worker as NodeWorker } from 'node:worker_threads';
import * as turfNs from '@turf/turf';

globalThis.turf = turfNs;
const M = await import('../../public/js/province-transfer.js');
const C = await import('../../public/js/province-transfer-client.js');

const DATA = new URL('../../public/data/', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const SIDES = JSON.parse(fs.readFileSync(new URL('countries-il.geojson', DATA), 'utf8')).features.map((f) => ({ key: f.id, geom: f.geometry, kind: 'country', name: f.id }));
const cache = new Map();
const provincesOf = (a3) => {
  if (!cache.has(a3)) cache.set(a3, JSON.parse(fs.readFileSync(new URL(`admin1/${a3}.json`, DATA), 'utf8')).features);
  return cache.get(a3);
};
const byId = (id) => provincesOf(id.split('-')[0]).find((f) => f.id === id);
const prov = (f) => ({ code: f.id, geom: f.geometry });
const side = (sides, k) => sides.find((s) => s.key === k);
const rect = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const J = (x) => JSON.stringify(x);

function apply(sides, res, receiverKey) {
  const out = [];
  const giverGeom = new Map(res.givers.map((g) => [g.key, g.geom]));
  let seen = false;
  for (const s of sides) {
    if (s.key === receiverKey) { out.push({ key: s.key, geom: res.receiverGeom }); seen = true; continue; }
    if (giverGeom.has(s.key)) { if (giverGeom.get(s.key)) out.push({ key: s.key, geom: giverGeom.get(s.key) }); continue; }
    out.push(s);
  }
  if (!seen) out.push({ key: receiverKey, geom: res.receiverGeom });
  return out;
}

// Ozel durumlar: antimeridyen (ileri ve geri), kaydirilmis cercevedeki devlet, cok il, sahipsiz il (unheld), self, nogiver
function durumlar() {
  const out = [];
  const add = (ad, girdi) => out.push([ad, girdi]);
  add('Nunavut -> GRL', { provinces: [prov(byId('CAN-634'))], sides: SIDES, receiver: side(SIDES, 'GRL') });
  add('Hatay + Idlib -> LBN', { provinces: [prov(byId('TUR-2289')), prov(byId('SYR-140'))], sides: SIDES, receiver: side(SIDES, 'LBN') });
  const cuk = prov(byId('RUS-2321'));
  const ileri = M.transferProvinces({ provinces: [cuk], sides: SIDES, receiver: side(SIDES, 'USA') });
  add('Cukotka -> USA', { provinces: [cuk], sides: SIDES, receiver: side(SIDES, 'USA') });
  const sonra = apply(SIDES, ileri, 'USA');
  add('Cukotka geri -> RUS', { provinces: [cuk], sides: sonra, receiver: side(sonra, 'RUS') });
  const st = { type: 'Polygon', coordinates: rect(181.5, -20, 182.5, -19.5) };
  const fs2 = [...SIDES, { key: 'item:st', geom: st }];
  add('Fiji Dogu -> 181-183 devlet', { provinces: [prov(byId('FJI-2618'))], sides: fs2, receiver: { key: 'item:st', geom: st } });
  const hatay = [prov(byId('TUR-2289'))];
  const r1 = M.transferProvinces({ provinces: hatay, sides: SIDES, receiver: { key: 'new', geom: null } });
  const bos = apply(SIDES, r1, 'new').filter((s) => s.key !== 'new');
  add('sahipsiz Hatay -> TUR (unheld)', { provinces: hatay, sides: bos, receiver: side(bos, 'TUR'), unheld: true });
  add('sahipsiz Hatay -> TUR (nogiver)', { provinces: hatay, sides: bos, receiver: side(bos, 'TUR') });
  add('Hatay -> TUR (self)', { provinces: hatay, sides: SIDES, receiver: side(SIDES, 'TUR') });
  add('Spratly -> VNM (nogiver)', { provinces: provincesOf('PGA').map(prov), sides: SIDES, receiver: side(SIDES, 'VNM') });
  add('bos istek', { provinces: [], sides: SIDES, receiver: SIDES[0] });
  return out;
}

test('v34 isci: yalin girdi (transferArgs) dogrudan cagriyla birebir ayni sonucu verir; taraflar suzulur', () => {
  for (const [ad, girdi] of durumlar()) {
    const yalin = M.transferArgs(girdi);
    assert.equal(J(M.transferProvinces(yalin)), J(M.transferProvinces(girdi)), ad);
    for (const s of yalin.sides) assert.deepEqual(Object.keys(s), ['key', 'geom'], `${ad}: taraf alanlari`);
    if (girdi.provinces.length && girdi.sides.length > 50) assert.ok(yalin.sides.length < girdi.sides.length / 10, `${ad}: ${yalin.sides.length} / ${girdi.sides.length} taraf`);
  }
  // alici, suzgece degmese de gider
  const g = { provinces: [prov(byId('TUR-2289'))], sides: SIDES, receiver: side(SIDES, 'JPN') };
  assert.ok(M.transferArgs(g).sides.some((s) => s.key === 'JPN'));
});

test('v34 isci: gercek isci dosyasi (worker_threads kabugu) turf.min.js\'i modul olarak yukler; sonuc birebir ayni', async () => {
  const w = new NodeWorker(new URL('../yardimcilar/il-isci-kabuk.mjs', import.meta.url));
  try {
    const gelen = [];
    let bekleyen = null;
    w.on('message', (m) => { gelen.push(m); if (bekleyen) { const b = bekleyen; bekleyen = null; b(); } });
    const sonraki = () => new Promise((r) => { if (gelen.length) r(); else bekleyen = r; }).then(() => gelen.shift());
    const hazir = await sonraki();
    assert.deepEqual(hazir, { ready: true });
    const secim = durumlar().filter(([ad]) => ['Nunavut -> GRL', 'Hatay + Idlib -> LBN', 'Cukotka geri -> RUS', 'sahipsiz Hatay -> TUR (unheld)'].includes(ad));
    let id = 0;
    for (const [ad, girdi] of secim) {
      w.postMessage({ id: ++id, args: M.transferArgs(girdi) });
      const m = await sonraki();
      assert.equal(m.id, id, ad);
      assert.equal(m.ok, true, `${ad}: ${m.message}`);
      assert.equal(J(m.res), J(M.transferProvinces(girdi)), ad);
    }
  } finally {
    await w.terminate();
  }
});

// Sahte tarayici iscisi: istemcinin protokolunu sinar (hesap ayni modulle, ayni yalin girdiyle)
class SahteIsci {
  constructor(url, opts) {
    this.url = String(url);
    this.opts = opts;
    this.alinan = [];
    this.kapali = false;
    SahteIsci.hepsi.push(this);
    if (SahteIsci.kip === 'sessiz') return;
    setTimeout(() => this.yay({ ready: SahteIsci.kip !== 'hazir-degil' }), 0);
  }
  yay(d) { if (!this.kapali && this.onmessage) this.onmessage({ data: d }); }
  postMessage(m) {
    this.alinan.push(m);
    if (SahteIsci.kip === 'coker') { setTimeout(() => { if (!this.kapali && this.onerror) this.onerror({ message: 'coktu', preventDefault() {} }); }, 0); return; }
    setTimeout(() => this.yay({ id: m.id, ok: true, res: M.transferProvinces(m.args) }), SahteIsci.gecikme);
  }
  terminate() { this.kapali = true; }
}

async function sahteyle(kip, fn, { gecikme = 0, readyMs = 5000 } = {}) {
  const hatalar = [];
  const ce = console.error;
  console.error = (...a) => hatalar.push(a.join(' '));
  SahteIsci.kip = kip;
  SahteIsci.gecikme = gecikme;
  SahteIsci.hepsi = [];
  globalThis.Worker = SahteIsci;
  C._resetTransferClient({ readyMs });
  try {
    await fn(hatalar);
  } finally {
    delete globalThis.Worker;
    console.error = ce;
    C._resetTransferClient();
  }
}

const KUCUK = () => ({ provinces: [prov(byId('TUR-2289'))], sides: SIDES, receiver: side(SIDES, 'SYR') });
const KUCUK2 = () => ({ provinces: [prov(byId('TUR-2289'))], sides: SIDES, receiver: side(SIDES, 'LBN') });

test('v34 isci istemcisi: Worker yoksa ana iste ayni sonuc', async () => {
  C._resetTransferClient();
  assert.equal(typeof globalThis.Worker, 'undefined');
  const g = KUCUK();
  assert.equal(J(await C.transferAsync(g)), J(M.transferProvinces(g)));
});

test('v34 isci istemcisi: modul isci acilir, yalin girdi gider, sonuc ayni; isci yeniden kullanilir', async () => {
  await sahteyle('normal', async () => {
    const g = KUCUK();
    const r = await C.transferAsync(g);
    assert.equal(J(r), J(M.transferProvinces(g)));
    assert.equal(SahteIsci.hepsi.length, 1);
    const w = SahteIsci.hepsi[0];
    assert.deepEqual(w.opts, { type: 'module' });
    assert.match(w.url, /province-transfer-worker\.js$/);
    assert.ok(w.alinan[0].args.sides.length < 20, `${w.alinan[0].args.sides.length} taraf`);
    await C.transferAsync(KUCUK2());
    assert.equal(SahteIsci.hepsi.length, 1, 'ikinci hesap ayni iscide');
  });
});

test('v34 isci istemcisi: en son istek kazanir (hazir beklerken ve hesap surerken); eskisi ABORTED, isci kesilir', async () => {
  await sahteyle('normal', async () => {
    // hazir beklerken
    const p1 = C.transferAsync(KUCUK());
    const p2 = C.transferAsync(KUCUK2());
    await assert.rejects(p1, (e) => C.isAborted(e));
    assert.equal(J(await p2), J(M.transferProvinces(KUCUK2())));
  }, { gecikme: 0 });
  await sahteyle('normal', async () => {
    // hesap surerken: ilk isci kapanir, yenisi acilir
    const p1 = C.transferAsync(KUCUK());
    await new Promise((r) => setTimeout(r, 10)); // ilk istek isciye gitti
    assert.equal(SahteIsci.hepsi[0].alinan.length, 1);
    const p2 = C.transferAsync(KUCUK2());
    await assert.rejects(p1, (e) => C.isAborted(e));
    assert.equal(SahteIsci.hepsi[0].kapali, true, 'suren hesap kesildi');
    assert.equal(J(await p2), J(M.transferProvinces(KUCUK2())));
    assert.equal(SahteIsci.hepsi.length, 2);
  }, { gecikme: 60 });
});

test('v34 isci istemcisi: isci duserse, hazir demezse ya da hic cevap vermezse ana iste ayni sonuc; bir daha denenmez', async () => {
  for (const [kip, opt] of [['coker', {}], ['hazir-degil', {}], ['sessiz', { readyMs: 40 }]]) {
    await sahteyle(kip, async (hatalar) => {
      const g = KUCUK();
      assert.equal(J(await C.transferAsync(g)), J(M.transferProvinces(g)), kip);
      const n = SahteIsci.hepsi.length;
      assert.equal(J(await C.transferAsync(KUCUK2())), J(M.transferProvinces(KUCUK2())), `${kip}: ikinci`);
      assert.equal(SahteIsci.hepsi.length, n, `${kip}: isci bir daha acilmadi`);
      assert.equal(hatalar.filter((h) => h.includes('[il aktar] isci calismadi')).length, 1, `${kip}: konsola bir kez`);
    }, opt);
  }
});

test('v34 isci istemcisi: pencere kapaninca bekleyen istek kesilir (ABORTED), isci kapanir', async () => {
  await sahteyle('normal', async () => {
    const p = C.transferAsync(KUCUK());
    await new Promise((r) => setTimeout(r, 10));
    C.closeTransferWorker();
    await assert.rejects(p, (e) => C.isAborted(e));
    assert.equal(SahteIsci.hepsi[0].kapali, true);
    // hazir beklerken kapanan pencere
    const q = C.transferAsync(KUCUK());
    C.closeTransferWorker();
    await assert.rejects(q, (e) => C.isAborted(e));
  }, { gecikme: 80 });
});

test('v34 isci: pencere ozet ve "Ver" hesabini isciye verir; Ver once karar, ayni girdide ozetin sonucu, beklerken degisimi denetler', () => {
  const src = read('public/js/province-transfer-ui.js');
  assert.match(src, /import \{ transferAsync, prewarmTransfer, closeTransferWorker, isAborted \} from '\.\/province-transfer-client\.js';/);
  const rc = src.slice(src.indexOf('function recompute() {'), src.indexOf('const recvName ='));
  assert.match(rc, /const input = transferInput\(codes, recvKey\);\n\s+let r;\n\s+try \{ r = await transferAsync\(input\); \} catch \(e\) \{ if \(isAborted\(e\)\) return; throw e; \}\n\s+if \(mine !== calcSeq\) return;\n\s+res = r;\n\s+resInput = input;/);
  const click = src.slice(src.indexOf("{ label: t('Ver', 'Give'), kind: 'primary', onClick: async () => {"));
  const body = click.slice(0, click.indexOf('applyProvinceTransfer('));
  const sira = ['provinceTransferBlocked()', 'sameTransferInput(input, resInput)', 'await transferAsync(input)',
    "[...selected].join('|') !== codes.join('|') || recvKey !== recvAtClick", 'sameTransferInput(transferInput(codes, recvKey), input)',
    'computeFor(codes, recvKey)', 'const late = provinceTransferBlocked();', 'if (!r.ok)'];
  let at = -1;
  for (const s of sira) { const i = body.indexOf(s, at + 1); assert.ok(i > at, `${s} sirada`); at = i; }
  // Ver kesilip false donunce modal dugmeyi tiklama anindaki haline dondurur: afterWork ozete gore yeniden boyar (inceleme Y1)
  const open = src.slice(src.indexOf('onOpen: (m) => {'));
  assert.match(open.slice(0, 600), /m\.afterWork = paintPrimary;/);
  assert.match(src, /primary\.disabled = !\(res && res\.ok && codes\.length && recvKey\) \|\| share\.busy\(\);/);
  // acilista isinir, kapanista kesilir
  assert.ok(src.indexOf('prewarmTransfer();') < src.indexOf('result = await ctx.ui.modal({'));
  const fin = src.slice(src.indexOf('} finally {', src.indexOf('result = await ctx.ui.modal({')));
  assert.match(fin.slice(0, 300), /closeTransferWorker\(\);/);
});

test('v34 isci: isci dosyasi turf\'u modul olarak ice aktarir, hazir mesajini en son yollar; CSP worker-src self', () => {
  const w = read('public/js/province-transfer-worker.js');
  assert.match(w, /^import '\/vendor\/turf\/turf\.min\.js';$/m);
  assert.match(w, /^import \{ transferProvinces \} from '\.\/province-transfer\.js';$/m);
  assert.ok(w.indexOf('self.onmessage =') < w.indexOf('self.postMessage({ ready:'), 'dinleyici hazirdan once');
  const srv = read('server/index.js');
  assert.match(srv, /worker-src 'self'/);
});
