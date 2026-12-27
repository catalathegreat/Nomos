// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v29 duzeltme 3, istemci (dogrula-kod-2 K-A, K-B, K-C;
// dogrula-arayuz-2 K1, K2): cok ilde il basina unheld ve yalniz tasinan ilin sahibi; ilin sahibi sinir adimlarinin taslak
// kararini izler (gizli il kaydinda da), taslak atilinca sahiplik de atilir; computeFor'un unheld yolu; alicinin
// kendiliginden secimi; cok ilde aktarilamayan ilin adi ve nedeni. Sahne: v25-komutanlik-ortak.js (sahte DOM ve store).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as turfNs from '@turf/turf';
import { ctx, setWorld, map, delegateWorld } from '../yardimcilar/v25-komutanlik-ortak.js';

globalThis.turf = turfNs;
const DATA = new URL('../../public/data/', import.meta.url);
const fileText = (rel) => fs.readFileSync(new URL(rel, DATA), 'utf8');
// il dosyalari diskten (istemci /data/admin1/<A3>.json ister)
globalThis.fetch = async (url) => {
  const m = /\/data\/(admin1\/[A-Z]{3}\.json|admin1\/index\.json)$/.exec(String(url));
  if (!m) return { ok: false, status: 404, json: async () => ({}) };
  const body = JSON.parse(fileText(m[1]));
  return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) };
};

const PT = await import('../../public/js/province-transfer-ui.js');
const G = await import('../../public/js/province-transfer.js');
const CD = await import('../../public/js/countries-draft.js');
const ops = await import('../../server/ops.js');
const vis = await import('../../shared/visibility.js');
const schema = await import('../../shared/schema.js');
const { setLang } = await import('../../shared/i18n.js');
let core;

const IL = { id: 's_k3', rev: 1, name: 'Deneme', settings: { borderBase: 'il' } };
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const ADMIN_VIS = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const sq = (x, y, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });
const HATAY = 'TUR-2289';
const AYDIN = 'TUR-2229';
const DEAD = 'i_silinmis0001';
const base = JSON.parse(fileText('countries-il.geojson'));
const baseGeom = (a3) => base.features.find((f) => f.id === a3).geometry;
const turProv = JSON.parse(fileText('admin1/TUR.json')).features;
const provGeom = (code) => turProv.find((f) => f.id === code).geometry;
const inter = (a, b) => {
  const r = turfNs.intersect(turfNs.featureCollection([turfNs.feature(a), turfNs.feature(b)]));
  return r ? turfNs.area(r) : 0;
};

before(async () => {
  setWorld();
  const c = ctx();
  (await import('../../public/js/render.js')).initRender(c);
  core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
});

// Hatay yeni devlete verilmis ve devlet silinmis: Turkiye'nin geometrisi Hatay'siz, Hatay'in kayitli sahibi silinmis oge
function deadOwnerWorld() {
  const sides = base.features.map((f) => ({ key: f.id, geom: f.geometry }));
  const r0 = G.transferProvinces({ provinces: [{ code: HATAY, geom: provGeom(HATAY) }], sides, receiver: { key: 'st', geom: null } });
  assert.ok(r0.ok);
  const countries = {
    TUR: { code: 'TUR', layerId: '', geometry: r0.givers[0].geom, visibility: ADMIN_VIS },
    SYR: { code: 'SYR', layerId: '', geometry: baseGeom('SYR'), visibility: ADMIN_VIS },
    [HATAY]: { code: HATAY, layerId: '', owner: DEAD, visibility: ADMIN_VIS },
  };
  setWorld({ session: IL, items: [], countries: JSON.parse(JSON.stringify(countries)) });
  return countries;
}

function serverSession(countries) {
  const admin = ops.makeProfile({ username: 'masa', displayName: 'Masa', role: 'admin', passHash: HASH });
  const s = ops.newSessionData({ name: 'K', admin });
  s.settings = ops.normalizeSettings({ borderBase: 'il' }, s.settings);
  const d = ops.makeProfile({ username: 'd1', displayName: 'Delege', role: 'delegate', passHash: HASH });
  s.profiles.push(d);
  for (const [code, ov] of Object.entries(countries)) s.countries[code] = schema.normalizeCountryOverride(ov, {});
  return { s, admin, d };
}
const viewOf = (s, p) => vis.filterStateFor({
  session: ops.sessionMeta(s, { admin: true }), me: null, profiles: s.profiles.map(schema.publicProfile), groups: s.groups,
  layers: s.layers, items: s.items, countries: s.countries, palette: s.palette, log: s.log, online: [],
}, p);

// ---------------------------------------------------------------- K-A ve K-C (computeFor'un unheld yolu)

test('K-A/K-C: pencerenin hesabi (computeFor) sahibi silinmis Hatay\'i olagan Aydin\'la birlikte il basina unheld ile tasir', async () => {
  const countries = deadOwnerWorld();
  await core.ensureAdmin1('TUR');
  assert.ok(core.provinceFeature(HATAY) && core.provinceFeature(AYDIN), 'Turkiye illeri yuklendi');
  assert.deepEqual(PT.deletedOwnerCodes([HATAY, AYDIN]), [HATAY], 'il basina: yalniz Hatay');
  assert.equal(PT.ownersDeleted([HATAY, AYDIN]), false, 'eski hepsi-ya-hic yardimcisi');
  const { res } = PT.computeFor([HATAY, AYDIN], 'country:SYR');
  assert.ok(res.ok, `${res.why} ${JSON.stringify(res.failed || res.check)}`);
  assert.deepEqual(res.givers.map((g) => g.key), ['country:TUR'], 'Aydin Turkiye\'den');
  assert.deepEqual(res.moved.slice().sort(), [AYDIN, HATAY]);
  assert.deepEqual(res.unheld, [HATAY]);
  for (const c of [HATAY, AYDIN]) assert.ok(inter(res.receiverGeom, provGeom(c)) >= turfNs.area(provGeom(c)) * 0.99, `${c} Suriye'de`);
  // tek basina Hatay da (geri verme)
  const one = PT.computeFor([HATAY], 'country:TUR').res;
  assert.ok(one.ok && one.givers.length === 0, `${one.why}`);
  // plan iki ilin de sahibini SYR yazar; sunucu kabul eder
  const b = await PT.buildProvincePlan([HATAY, AYDIN], 'country:SYR', res);
  // sinirlar dogrudan (iki ulke de yalniz masada); kaydi olmayan Aydin eski kurala gore taslakta acilir
  const ownerOf = (s) => ('owner' in s.patch ? s.patch.owner : s.patch.pending && 'owner' in s.patch.pending ? s.patch.pending.owner : undefined);
  const owners = b.plan.steps.filter((s) => (s.code === HATAY || s.code === AYDIN) && ownerOf(s) !== undefined).map((s) => [s.code, ownerOf(s)]);
  assert.deepEqual(owners.sort(), [[AYDIN, 'SYR'], [HATAY, 'SYR']]);
  const { s, admin } = serverSession(countries);
  ops.applyOp(s, admin, { kind: 'country:batch', steps: b.plan.steps, title: b.title, titleEn: b.titleEn });
  // sahnede ulke adlari yuklu degil (kod); verensiz Hatay icin "Hiçbir ülke" de yazilir
  assert.equal(b.title, '2 il el değiştirdi (Hatay, Aydın): TUR, Hiçbir ülke → SYR');
  assert.equal(s.countries[HATAY].owner, 'SYR');
  assert.equal((s.countries[AYDIN].pending || {}).owner, 'SYR');
  // sonra Hatay Turkiye'ye geri verilebilir: SYR veren
  setWorld({ session: IL, items: [], countries: JSON.parse(JSON.stringify(s.countries)) });
  const back = PT.computeFor([HATAY], 'country:TUR').res;
  assert.ok(back.ok, `${back.why}`);
  assert.deepEqual(back.givers.map((g) => g.key), ['country:SYR']);
  assert.ok(inter(back.receiverGeom, provGeom(HATAY)) >= turfNs.area(provGeom(HATAY)) * 0.99);
});

test('K-A: plan yalniz gercekten tasinan iller icin owner yazar (res.moved)', async () => {
  setWorld({ session: IL, countries: {} });
  const res = { ok: true, area: 1, receiverGeom: sq(36, 35, 2), givers: [{ key: 'country:TUR', geom: sq(30, 37, 3), whole: false, area: 1 }], moved: [AYDIN] };
  const b = await PT.buildProvincePlan([HATAY, AYDIN], 'country:SYR', res);
  const codes = new Set(b.plan.steps.map((s) => s.code));
  assert.ok(codes.has(AYDIN));
  assert.ok(!codes.has(HATAY), 'tasinmayan ilin adimi yok');
  assert.match(b.title, /^Aydın el değiştirdi|^Aydin el değiştirdi/);
});

test('K-A: cok ilde aktarilamayan ilin adi ve nedeni pencerede yazar (TR ve EN)', () => {
  setWorld({ session: IL, countries: {} });
  const res = { ok: false, why: 'nogiver', failed: [{ code: 'PGA-X0', why: 'nogiver' }, { code: HATAY, why: 'self' }] };
  const nameOf = (c) => ({ 'PGA-X0': 'Spratly', [HATAY]: 'Hatay' })[c];
  const tr = PT.whyText(res, { to: 'Türkiye', count: 2, nameOf });
  assert.match(tr, /Aktarılamıyor: Spratly\. Bu il haritada hiçbir ülkenin topraklarında değil\./);
  assert.match(tr, /Aktarılamıyor: Hatay\. Zaten Türkiye topraklarında\./);
  assert.match(tr, /Hiçbir il aktarılmadı/);
  setLang('en', { reload: false });
  try {
    const en = PT.whyText(res, { to: 'Turkey', count: 2, nameOf });
    assert.match(en, /Cannot be transferred: Spratly\. This province is not in the territory/);
    assert.match(en, /Already in the territory of Turkey/);
    assert.match(en, /No province was transferred/);
  } finally { setLang('tr', { reload: false }); }
  // tek ilde eski metin
  assert.match(PT.whyText({ ok: false, why: 'nogiver', failed: [{ code: HATAY, why: 'nogiver' }] }, { count: 1 }), /Seçili iller haritada hiçbir ülkenin/);
});

// ---------------------------------------------------------------- K-B: ilin sahibi sinirin taslak kararini izler

const RES = { ok: true, area: 5.5e9, receiverGeom: sq(36, 35, 2), givers: [{ key: 'country:TUR', geom: sq(30, 37, 3), whole: false, area: 5.5e9 }], moved: [HATAY] };

for (const [label, hatay] of [
  ['gizli (haritadan kaldirilmis) herkese acik il kaydi', { code: HATAY, layerId: '', visibility: PUB, hidden: true }],
  ['yalniz Kriz Masasina acik il kaydi', { code: HATAY, layerId: '', visibility: ADMIN_VIS, name: 'Antakya' }],
  ['adi degismis herkese acik il kaydi', { code: HATAY, layerId: '', visibility: PUB, name: 'Antakya' }],
  ['kaydi olmayan il', null],
]) {
  test(`K-B: ${label}; TUR ve SYR taslakta: owner pending.owner, delege yayindan once gormez, taslak atilinca sahiplik de atilir`, async () => {
    const countries = hatay ? { [HATAY]: hatay } : {};
    setWorld({ session: IL, countries: JSON.parse(JSON.stringify(countries)) });
    const b = await PT.buildProvincePlan([HATAY], 'country:SYR', RES);
    const steps = b.plan.steps;
    const h = steps.filter((x) => x.code === HATAY);
    assert.ok(steps.some((x) => x.code === 'TUR' && x.patch.pending && x.patch.pending.geometry), 'TUR taslakta');
    assert.ok(h.some((x) => x.patch.pending && x.patch.pending.owner === 'SYR'), JSON.stringify(h));
    assert.ok(!h.some((x) => 'owner' in x.patch), `dogrudan owner yazilmaz: ${JSON.stringify(h)}`);
    const { s, admin, d } = serverSession(countries);
    ops.applyOp(s, admin, { kind: 'country:batch', steps, title: b.title, titleEn: b.titleEn });
    assert.equal(s.countries[HATAY].owner, undefined, 'sunucuda ana owner yok');
    assert.equal(s.countries[HATAY].pending.owner, 'SYR');
    const seen = viewOf(s, d).countries[HATAY];
    assert.ok(!(seen && (seen.owner || seen.pending)), `delege yayindan once: ${JSON.stringify(seen)}`);
    // taslagi at (masanin "Taslagi at"i): zincirdeki her kaydin taslagi gider, sahiplik de
    setWorld({ session: IL, countries: JSON.parse(JSON.stringify(s.countries)) });
    const sent = [];
    const op0 = core.ctx.op;
    core.ctx.op = async (kind, data) => { sent.push({ kind, ...data }); return {}; };
    let n;
    try { n = await CD.discardDrafts({ kind: 'country', id: 'TUR' }); } finally { core.ctx.op = op0; }
    assert.ok(n >= 3, `atilan taslak ${n}`);
    const hatayOps = sent.filter((m) => m.code === HATAY);
    assert.equal(hatayOps.length, 1, JSON.stringify(sent.map((m) => [m.kind, m.code])));
    for (const m of sent) ops.applyOp(s, admin, m);
    const after = s.countries[HATAY] || {};
    assert.ok(!after.owner && !(after.pending && after.pending.owner), `taslak atilinca sahiplik kalmadi: ${JSON.stringify(after)}`);
  });
}

test('K-B: sinirlar dogrudan yaziliyorsa (iki ulke de yalniz masada) ilin sahibi eski kurala gore', async () => {
  const countries = {
    TUR: { code: 'TUR', layerId: '', visibility: ADMIN_VIS },
    SYR: { code: 'SYR', layerId: '', visibility: ADMIN_VIS },
    [HATAY]: { code: HATAY, layerId: '', visibility: ADMIN_VIS },
  };
  setWorld({ session: IL, countries: JSON.parse(JSON.stringify(countries)) });
  const b = await PT.buildProvincePlan([HATAY], 'country:SYR', RES);
  const h = b.plan.steps.filter((x) => x.code === HATAY);
  assert.ok(h.some((x) => x.patch.owner === 'SYR'), JSON.stringify(h));
  assert.ok(!b.plan.steps.some((x) => x.patch && x.patch.pending), 'taslak yok');
});

// ---------------------------------------------------------------- K1: alicinin kendiliginden secimi (saf karar)

test('K1: il secili degilken alici yok; masa elle secmedikce liste her yeniden dizilince ilk satir; elle secim korunur', () => {
  const alpha = [{ key: 'country:VIR' }, { key: 'country:AFG' }];
  const near = [{ key: 'country:SYR' }, { key: 'country:IRQ' }, { key: 'country:VIR' }];
  assert.equal(PT.pickReceiver({ recvKey: '', manual: false, choices: alpha, hasProvinces: false }), '', 'il yokken alici yok');
  assert.equal(PT.pickReceiver({ recvKey: 'country:VIR', manual: false, choices: alpha, hasProvinces: false }), '');
  // eski kusur: alfabedeki ilk satir secili kaliyordu; il secilince liste yeniden dizilir, secim yenilenir
  assert.equal(PT.pickReceiver({ recvKey: 'country:VIR', manual: false, choices: near, hasProvinces: true }), 'country:SYR');
  assert.equal(PT.pickReceiver({ recvKey: 'country:SYR', manual: false, choices: [{ key: 'country:IRQ' }, { key: 'country:SYR' }], hasProvinces: true }), 'country:IRQ');
  // elle secilen korunur (listede kaldikca); 'new' de
  assert.equal(PT.pickReceiver({ recvKey: 'country:IRQ', manual: true, choices: near, hasProvinces: true }), 'country:IRQ');
  assert.equal(PT.pickReceiver({ recvKey: 'new', manual: true, choices: near, hasProvinces: true }), 'new');
  assert.equal(PT.pickReceiver({ recvKey: 'country:LBN', manual: true, choices: near, hasProvinces: true }), 'country:SYR', 'listeden cikan elle secim');
  assert.equal(PT.pickReceiver({ recvKey: '', manual: false, choices: [], hasProvinces: true }), 'new');
});

test('K1/K2: kaynak sozlesmesi: secili alici satiri gorunur yapilir; ad kutusu ozeti de yeniler; dugme nedenli kapanir', () => {
  const src = fs.readFileSync(new URL('../../public/js/province-transfer-ui.js', import.meta.url), 'utf8');
  assert.match(src, /scrollIntoView\(\{ block: 'nearest' \}\)/);
  assert.match(src, /recvKey = pickReceiver\(/);
  assert.match(src, /nameIn\.addEventListener\('input', \(\) => \{ if \(res && res\.ok\) paintSummary\(res, false\)/);
  assert.match(src, /primary\.title = !codes\.length \? WHY_TEXT\.empty\(\)/);
  // delegede hicbir sey degismez: giris yok
  delegateWorld();
  assert.match(PT.provinceTransferBlocked(), /yalnız Kriz Masası/);
});
