// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v34 il aktarma hizi:
// (1) public/js/province-transfer.js fark, kesisim ve alici birlesimine yalniz gercekten degebilen parcalari sokar (mayTouch);
//     sonuc 8968c45'in donmus kopyasiyla (test/fixtures/il-aktar-taban-8968c45) geometri olarak birebir ayni. Polyclip'ten
//     artik gecmeyen parcalar kendi halka baslangici, yonu ve parca sirasiyla doner: karsilastirma kanonik bicimde.
// (2) Il aktar penceresi "Ver"de, girdi ozetteki hesabinkiyle ayniysa hesabi yinelemez (sameTransferInput).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';

globalThis.turf = turfNs;
const YENI = await import('../../public/js/province-transfer.js');
const ESKI = await import('../fixtures/il-aktar-taban-8968c45/province-transfer.js');

const DATA = new URL('../../public/data/', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const base = JSON.parse(fs.readFileSync(new URL('countries-il.geojson', DATA), 'utf8'));
const SIDES = base.features.map((f) => ({ key: f.id, geom: f.geometry }));
const cache = new Map();
const provincesOf = (a3) => {
  if (!cache.has(a3)) cache.set(a3, JSON.parse(fs.readFileSync(new URL(`admin1/${a3}.json`, DATA), 'utf8')).features);
  return cache.get(a3);
};
const byId = (id) => provincesOf(id.split('-')[0]).find((f) => f.id === id);
const prov = (f) => ({ code: f.id, geom: f.geometry });
const side = (sides, k) => sides.find((s) => s.key === k);

// Kanonik bicim: halka kapanis noktasi atilir, en kucuk koseden baslatilir, iki yonden kucugu secilir; delikler ve
// parcalar siralanir. Iki geometri ayni kose dizilerinden olusuyorsa kanonik bicimleri esittir.
function canonRing(r) {
  const pts = r.slice(0, -1).map((c) => `${c[0]},${c[1]}`);
  // en kucuk kose(ler)den baslayan donusler; iki yonden kucugu (dogrusal: genelde tek aday)
  const best = (arr) => {
    let m = arr[0];
    for (const x of arr) if (x < m) m = x;
    let s = null;
    arr.forEach((x, i) => {
      if (x !== m) return;
      const rot = arr.slice(i).concat(arr.slice(0, i)).join(';');
      if (s === null || rot < s) s = rot;
    });
    return s;
  };
  const a = best(pts);
  const b = best([...pts].reverse());
  return a < b ? a : b;
}
const canonPoly = (p) => [canonRing(p[0]), ...p.slice(1).map(canonRing).sort()].join('|');
const canon = (g) => (g ? YENI.polygonsOf(g).map(canonPoly).sort() : null);

function karsilastir(ad, girdi) {
  const e = ESKI.transferProvinces(girdi);
  const y = YENI.transferProvinces(girdi);
  assert.equal(y.ok, e.ok, `${ad}: ok`);
  assert.equal(y.why, e.why, `${ad}: why`);
  if (!e.ok) return { e, y };
  assert.deepEqual(y.moved, e.moved, `${ad}: moved`);
  assert.deepEqual(y.unheld, e.unheld, `${ad}: unheld`);
  assert.ok(Math.abs(y.area - e.area) < 1, `${ad}: alan ${y.area} / ${e.area}`);
  assert.deepEqual(y.givers.map((g) => [g.key, g.whole]), e.givers.map((g) => [g.key, g.whole]), `${ad}: verenler`);
  y.givers.forEach((g, i) => assert.deepEqual(canon(g.geom), canon(e.givers[i].geom), `${ad}: veren ${g.key} geometrisi`));
  assert.deepEqual(canon(y.receiverGeom), canon(e.receiverGeom), `${ad}: alici geometrisi`);
  for (const k of ['newParts', 'newHoles']) assert.equal(y.check[k], e.check[k], `${ad}: ${k}`);
  assert.ok(Math.abs(y.check.overlap - e.check.overlap) < 1, `${ad}: overlap`);
  return { e, y };
}

// Durum: taraflar listesi uzerinde aktarimi uygula (v29-il-aktar-geo.test.js ile ayni)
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

test('v34: en agir aktarimlar 8968c45 ile geometri olarak birebir ayni (Nunavut, Quebec, British Columbia, Krasnoyarsk)', () => {
  for (const [il, to] of [['CAN-634', 'GRL'], ['CAN-634', 'USA'], ['CAN-683', 'USA'], ['CAN-633', 'USA'], ['RUS-2603', 'KAZ']]) {
    karsilastir(`${il} -> ${to}`, { provinces: [prov(byId(il))], sides: SIDES, receiver: side(SIDES, to) });
  }
});

test('v34: Nunavut -> Gronland: 224 parcanin hicbiri Gronland\'a degmez, birlesim yok (eskide Ellesmere kutu penceresiyle giriyordu)', () => {
  const r = YENI.transferProvinces({ provinces: [prov(byId('CAN-634'))], sides: SIDES, receiver: side(SIDES, 'GRL') });
  assert.equal(r.ok, true);
  assert.ok(r.check.pieces > 200, `${r.check.pieces}`);
  assert.equal(r.check.joined, 0);
});

test('v34: ozel durumlar ayni: Cukotka antimeridyen ileri ve geri, Hatay + Idlib -> LBN, Turkiye\'nin ilk 12 ili -> SYR', () => {
  const cuk = byId('RUS-2321');
  const ileri = karsilastir('Cukotka -> USA', { provinces: [prov(cuk)], sides: SIDES, receiver: side(SIDES, 'USA') });
  const sonra = apply(SIDES, ileri.e, 'USA');
  karsilastir('Cukotka geri -> RUS', { provinces: [prov(cuk)], sides: sonra, receiver: side(sonra, 'RUS') });
  karsilastir('Hatay + Idlib -> LBN', { provinces: [prov(byId('TUR-2289')), prov(byId('SYR-140'))], sides: SIDES, receiver: side(SIDES, 'LBN') });
  for (const f of provincesOf('TUR').slice(0, 12)) karsilastir(`${f.id} -> SYR`, { provinces: [prov(f)], sides: SIDES, receiver: side(SIDES, 'SYR') });
});

test('v34: sameTransferInput yalniz ayni iller, alici, taraf geometrisi NESNELERI ve unheld listesinde dogru der', () => {
  const { sameTransferInput } = YENI;
  const g1 = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
  const g2 = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }; // ayni icerik, baska nesne
  const pg = { type: 'Polygon', coordinates: [[[0, 0], [0.5, 0], [0.5, 0.5], [0, 0]]] };
  const kur = (o = {}) => ({
    provinces: [{ code: 'TUR-1', geom: pg }],
    sides: [{ key: 'country:TUR', geom: g1 }, { key: 'country:SYR', geom: g2 }],
    receiver: { key: 'country:SYR', geom: g2 },
    unheld: [],
    ...o,
  });
  const a = kur();
  assert.equal(sameTransferInput(a, kur()), true);
  assert.equal(sameTransferInput(a, null), false);
  assert.equal(sameTransferInput(a, kur({ provinces: [{ code: 'TUR-2', geom: pg }] })), false, 'il kodu');
  assert.equal(sameTransferInput(a, kur({ provinces: [{ code: 'TUR-1', geom: { ...pg } }] })), false, 'il geometrisi baska nesne');
  assert.equal(sameTransferInput(a, kur({ sides: [{ key: 'country:TUR', geom: { ...g1 } }, { key: 'country:SYR', geom: g2 }] })), false, 'taraf geometrisi degisti');
  assert.equal(sameTransferInput(a, kur({ sides: [{ key: 'country:TUR', geom: g1 }] })), false, 'taraf sayisi');
  assert.equal(sameTransferInput(a, kur({ receiver: { key: 'country:TUR', geom: g1 } })), false, 'alici');
  assert.equal(sameTransferInput(a, kur({ receiver: { key: 'new', geom: null } })), false, 'yeni devlet');
  assert.equal(sameTransferInput(a, kur({ unheld: ['TUR-1'] })), false, 'unheld');
  assert.equal(sameTransferInput(kur({ receiver: { key: 'new', geom: null } }), kur({ receiver: { key: 'new', geom: null } })), true);
});

test('v34: "Ver" hesabi yinelemez: once karar (provinceTransferBlocked), sonra ayni girdide ozetin sonucu, degilse hesap', () => {
  const src = read('public/js/province-transfer-ui.js');
  const click = src.slice(src.indexOf("{ label: t('Ver', 'Give'), kind: 'primary', onClick: async () => {"));
  const body = click.slice(0, click.indexOf('applyProvinceTransfer('));
  const iBlocked = body.indexOf('provinceTransferBlocked()');
  const iSame = body.indexOf('res && resInput && sameTransferInput(input, resInput) ? res : null');
  const iCompute = body.indexOf('computeFor(codes, recvKey)');
  assert.ok(iBlocked > 0 && iSame > iBlocked && iCompute > iSame, `${iBlocked} ${iSame} ${iCompute}`);
  // ozet hesabi girdisini saklar, yeni hesap baslarken siler (isci yolu: test/v34-il-isci.test.js)
  const rc = src.slice(src.indexOf('function recompute() {'), src.indexOf('const recvName ='));
  assert.match(rc, /res = null;\n\s+resInput = null;/);
  assert.match(rc, /res = r;\n\s+resInput = input;/);
});

// ---------------------------------------------------------------- v34 bagimsiz inceleme karsi ornekleri (sentetik)
const sq = (x0, y0, x1, y1) => [[[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]]];
const P = (c) => ({ type: 'Polygon', coordinates: c });
const MP = (cs) => ({ type: 'MultiPolygon', coordinates: cs });
const fixture = (ad) => JSON.parse(fs.readFileSync(new URL(`../fixtures/il-aktar-taban-8968c45/${ad}.json`, import.meta.url), 'utf8'));

test('v34 inceleme K1: il parcasi kutuya kirpilmaz (kirpma kesisim koselerini son basamakta kaydirip alan denetimini dusuruyordu)', () => {
  const { e, y } = karsilastir('egik kenarli ulke + uzerinde devlet', fixture('karsi-ornek-ulp'));
  assert.equal(e.ok, true);
  assert.equal(y.ok, true);
});

test('v34 inceleme K3: kenara alinan alici parcalari alan toleransini daraltmaz', () => {
  const { e, y } = karsilastir('kullanilmayan alici parcalari', fixture('karsi-ornek-tol'));
  assert.equal(y.ok, true);
  assert.equal(y.check.tol, e.check.tol);
});

test('v34 inceleme K2: kendini kesen devlet halkasinin iki kez sarilan kivrimi polyclip gibi ic sayilir (sarim kurali)', () => {
  const curl = [[0, 0], [3, 0], [3, 3], [0, 3], [0, 1.5], [1.5, 1.5], [1.505, 1.5], [1.505, 1.505], [1.5, 1.505], [1.5, 1.5], [0, 1.5], [0, 0]];
  // a) il tamamen kivrimin icinde; b) ilin adasi kivrimda, anakarasi devletin olagan bolgesinde; k) anakara devletin ayri parcasinda
  karsilastir('kivrimda il', { provinces: [{ code: 'X-1', geom: P(sq(1.501, 1.501, 1.504, 1.504)) }], sides: [{ key: 'S', geom: P([curl]) }], receiver: { key: 'new', geom: null } });
  karsilastir('kivrimda ada', { provinces: [{ code: 'X-2', geom: MP([sq(2.0, 2.0, 2.2, 2.2), sq(1.501, 1.501, 1.504, 1.504)]) }], sides: [{ key: 'S', geom: P([curl]) }], receiver: { key: 'R', geom: P(sq(3, 2.0, 3.5, 2.5)) } });
  const { y } = karsilastir('kivrimda ada, anakara ayri parcada', { provinces: [{ code: 'X-3', geom: MP([sq(5.2, 0.2, 5.8, 0.8), sq(1.501, 1.501, 1.504, 1.504)]) }], sides: [{ key: 'S', geom: MP([[curl], sq(5, 0, 6, 1)]) }], receiver: { key: 'new', geom: null } });
  // ada aliciya gecti, verende ilin alanindan bir sey kalmadi
  const kalan = turfNs.intersect(turfNs.featureCollection([turfNs.feature(y.givers[0].geom), turfNs.polygon(sq(1.501, 1.501, 1.504, 1.504))]));
  assert.ok(!kalan || turfNs.area(kalan) < 1, `verende kalan ada ${kalan ? turfNs.area(kalan) : 0} m2`);
});

test('v34 inceleme K4: ile degmeyen veren ve alici parcalari ham kalir (uzak parcalar gibi): elle cizilmis papyon parca silinmez', () => {
  const L = [[[0, 0], [1, 0], [1, 0.5], [0.5, 0.5], [0.5, 1], [0, 1], [0, 0]]];
  const bigL = [[[-0.1, -0.1], [1.1, -0.1], [1.1, 0.45], [0.45, 0.45], [0.45, 1.1], [-0.1, 1.1], [-0.1, -0.1]]];
  const bow = [[[0.6, 0.6], [0.9, 0.9], [0.9, 0.6], [0.6, 0.9], [0.6, 0.6]]]; // kendini kesen, turf alani ~0
  const r = YENI.transferProvinces({ provinces: [{ code: 'X-1', geom: P(L) }], sides: [{ key: 'S', geom: MP([bigL, bow]) }], receiver: { key: 'new', geom: null } });
  assert.equal(r.ok, true, r.why);
  assert.ok(YENI.polygonsOf(r.givers[0].geom).some((p) => JSON.stringify(p) === JSON.stringify(bow)), 'papyon parca verende aynen');
  // alicinin ile degmeyen, kendi icinde ortusen iki parcasi aynen kalir; il aliciya eklenir
  const R = MP([sq(0.6, 0.6, 0.8, 0.8), sq(0.7, 0.7, 0.9, 0.9), sq(1.2, 0, 1.5, 1)]);
  const r2 = YENI.transferProvinces({ provinces: [{ code: 'X-1', geom: P(L) }], sides: [{ key: 'U', geom: P(bigL) }, { key: 'R', geom: R }], receiver: { key: 'R', geom: R } });
  assert.equal(r2.ok, true, r2.why);
  const rp = YENI.polygonsOf(r2.receiverGeom).map((p) => JSON.stringify(p));
  for (const p of [sq(0.6, 0.6, 0.8, 0.8), sq(0.7, 0.7, 0.9, 0.9)]) assert.ok(rp.includes(JSON.stringify(p)), 'degmeyen alici parcasi aynen');
});

test('v34 inceleme (arayuz) K1: sameTransferInput unheld === true (butun iller sahipsiz) ile [] ayri sayar', () => {
  const g = P(sq(0, 0, 1, 1));
  const kur = (unheld) => ({ provinces: [{ code: 'A-1', geom: g }], sides: [{ key: 'S', geom: g }], receiver: { key: 'new', geom: null }, unheld });
  assert.equal(YENI.sameTransferInput(kur(true), kur([])), false);
  assert.equal(YENI.sameTransferInput(kur([]), kur(true)), false);
  assert.equal(YENI.sameTransferInput(kur(true), kur(true)), true);
});
