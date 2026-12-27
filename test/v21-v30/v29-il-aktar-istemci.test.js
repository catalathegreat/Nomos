// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. SPEC-v29 4.2 istemci: il aktarma girisleri (yalniz masa,
// yalniz yeni taban; eski tabanda sonuk ve nedenli), tek country:batch plani (veren, alici, ilin owner'i, baglar; taslak kurali,
// geri verince owner silinir), gunluk metni (ad ve kod korunur, ada bitisen ek yok), kaynak sozlesmeleri. Sahne:
// v25-komutanlik-ortak.js (sahte DOM ve store).
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ctx, setWorld, delegateWorld, store, map } from '../yardimcilar/v25-komutanlik-ortak.js';

const CM = await import('../../public/js/contextmenu.js');
const PT = await import('../../public/js/province-transfer-ui.js');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const at = { lat: 36.2, lng: 36.16 };
const sq = (x, y, w = 1) => ({ type: 'Polygon', coordinates: [[[x, y], [x + w, y], [x + w, y + w], [x, y + w], [x, y]]] });
const IL = { id: 's_k3', rev: 1, name: 'Deneme', settings: { borderBase: 'il' } };
// Sahnede Natural Earth ve il dosyalari yuklu degil: adlar herkese acik kayitlardan gelir (taban ulke gibi taslak kurali)
const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
const NAMED = {
  TUR: { code: 'TUR', layerId: '', name: 'Türkiye', nameEn: 'Turkey', visibility: PUB },
  SYR: { code: 'SYR', layerId: '', name: 'Suriye', nameEn: 'Syria', visibility: PUB },
  'TUR-2289': { code: 'TUR-2289', layerId: '', name: 'Hatay', nameEn: 'Hatay', visibility: PUB },
};

before(async () => {
  setWorld();
  const c = ctx();
  (await import('../../public/js/render.js')).initRender(c);
  (await import('../../public/js/pick.js')).initPick(c);
  (await import('../../public/js/draw.js')).initDraw(c);
  CM.initContextMenu({ ...ctx(), map: { ...map, getContainer: () => ({ addEventListener() {}, parentElement: null }) } });
  // Ulke katmaninin baglami (ctx, map, store) initCountries'in ilk uc satirinda kurulur; sahnede Leaflet canvas yok, kurulumun
  // gerisi burada durur. Ulke sinirlari yuklenmemis kalir (loaded false).
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), map }); } catch { /* L.canvas sahnede yok */ }
  assert.ok(core.store, 'cekirdegin store baglami kuruldu');
});

test('girisler: eski tabanda sonuk ve nedenli; yeni tabanda acik (ulkeler yuklenince); delegede hic yok', () => {
  setWorld();
  assert.match(PT.provinceTransferBlocked(), /eski sınır verisini kullanıyor; önce Hesap menüsü › Komite › Sınırları illere oturt/);
  const row = CM.provinceRow(at);
  assert.equal(row.disabled, true);
  assert.equal(row.label, 'İl aktar…');
  assert.match(row.title, /eski sınır verisini/);
  setWorld({ session: IL });
  // Node sahnesinde ulke sinirlari yuklu degil: neden degisir (eski taban nedeni kalkar)
  assert.match(PT.provinceTransferBlocked(), /henüz yüklenmedi/);
  delegateWorld();
  assert.match(PT.provinceTransferBlocked(), /yalnız Kriz Masası/);
  const rows = CM.mapRows(at).filter((r) => r && !r.sep && !r.head).map((r) => r.label);
  assert.ok(!rows.some((x) => /İl aktar|Bu ili ver/.test(x)), rows.join(' | '));
  // ilk kayit taslakta: kaydi olmayan ilde yalniz taslak tasiyan kayit (yayina kadar delegeye gitmez)
  setWorld({ session: IL });
});

test('plan: Hatay TUR -> SYR tek country:batch; herkese acik ulkelerde taslak; ilin owner taslakta; hepsi bagli', async () => {
  setWorld({ session: IL, countries: { ...NAMED } });
  const res = { ok: true, area: 5.5e9, receiverGeom: sq(36, 35, 2), givers: [{ key: 'country:TUR', geom: sq(30, 37, 3), whole: false, area: 5.5e9 }] };
  const b = await PT.buildProvincePlan(['TUR-2289'], 'country:SYR', res);
  const steps = b.plan.steps;
  const up = (code) => steps.filter((s) => s.kind === 'country:update' && s.code === code);
  assert.ok(up('SYR').some((s) => s.patch.pending && s.patch.pending.geometry), 'alici sinir taslakta');
  assert.ok(up('TUR').some((s) => s.patch.pending && s.patch.pending.geometry), 'veren sinir taslakta');
  const h = up('TUR-2289');
  assert.ok(h.some((s) => s.patch.pending && s.patch.pending.owner === 'SYR'), JSON.stringify(h));
  assert.ok(h.every((s) => !('geometry' in s.patch) && !('capital' in s.patch)), 'ilin siniri yazilmaz');
  const linked = h.at(-1).patch.linked.map((l) => l.id).sort();
  assert.deepEqual(linked, ['SYR', 'TUR'], 'il, veren ve alici birlikte yayinlanir');
  assert.equal(b.title, 'Hatay el değiştirdi: Türkiye → Suriye');
  assert.equal(b.titleEn, 'Hatay changed hands: Turkey → Syria');
  assert.equal(b.owner, 'SYR');
});

test('plan: geri verme owner alanini siler (null); tam ilhakta veren gizlenir; yeni devlet ogesi ilin sahibi olur', async () => {
  setWorld({ session: IL, countries: { 'TUR-2289': { code: 'TUR-2289', owner: 'SYR', layerId: '', visibility: { mode: 'admin' } } } });
  const back = await PT.buildProvincePlan(['TUR-2289'], 'country:TUR', { ok: true, area: 1, receiverGeom: sq(30, 37, 3), givers: [{ key: 'country:SYR', geom: sq(36, 35, 1), whole: false, area: 1 }] });
  const h = back.plan.steps.filter((s) => s.code === 'TUR-2289');
  // TUR ve SYR'nin kaydi yok: sinirlar taslakta, ilin sahibi de taslakta silinir (duzeltme 3, dogrulama K-B)
  assert.ok(h.some((s) => s.patch.pending && s.patch.pending.owner === null), JSON.stringify(h));
  setWorld({ session: IL });
  const whole = await PT.buildProvincePlan(['ARM-1', 'ARM-2'], 'country:AZE', { ok: true, area: 1, receiverGeom: sq(45, 39, 3), givers: [{ key: 'country:ARM', geom: null, whole: true, area: 1 }] });
  assert.ok(whole.plan.steps.some((s) => s.code === 'ARM' && s.patch.pending && s.patch.pending.hidden === true));
  assert.match(whole.title, /^2 il el değiştirdi \(.*\): .* → /);
  const st = await PT.buildProvincePlan(['TUR-2289'], 'new', { ok: true, area: 1, receiverGeom: sq(36, 36, 1), givers: [{ key: 'country:TUR', geom: sq(30, 37, 3), whole: false, area: 1 }] }, 'Antakya Cumhuriyeti');
  assert.ok(st.plan.steps.some((s) => s.code === 'TUR-2289' && s.patch.draftOnly === true), 'kaydi olmayan ilde yalniz taslak kaydi');
  const create = st.plan.steps.find((s) => s.kind === 'item:create');
  assert.equal(create.item.kind, 'state');
  assert.equal(create.item.title, 'Antakya Cumhuriyeti');
  assert.ok(st.plan.steps.some((s) => s.code === 'TUR-2289' && s.patch.pending && s.patch.pending.owner === create.item.id));
  assert.ok(st.plan.steps.findIndex((s) => s.kind === 'item:create') < st.plan.steps.findIndex((s) => s.code === 'TUR-2289'), 'devlet once kurulur');
});

test('denetim nedenleri iki dilli ve "kaydedilmez" der; ada bitisen ek yok', () => {
  setWorld({ session: IL });
  for (const why of ['area', 'crumb', 'overlap', 'size']) assert.match(PT.whyText({ why, check: { areaDiff: 2e5, overlap: 3e4, newParts: 2 } }), /kaydedilmez/, why);
  assert.match(PT.whyText({ why: 'self' }, { to: 'Suriye' }), /zaten Suriye topraklarında/);
  assert.match(PT.whyText({ why: 'nogiver' }), /hiçbir ülkenin/);
});

test('kaynak sozlesmeleri: girisler yalniz masada; yazan dugme markWrite; kayit sendPlan ile; kisayol yok; 44 px', () => {
  const insp = read('public/js/panels/inspector.js');
  const pa = insp.slice(insp.indexOf('function provinceActions'), insp.indexOf('// ---------------------------------------------------------------- cizim / goster-gizle'));
  assert.match(pa, /markWrite\(btn\(t\('Başka ülkeye ver…', 'Give to another country…'\)/);
  assert.match(pa, /if \(why\) give\.disabled = true;/);
  // il paneli eylemleri yalniz duzenlenebilir (masa) dalda: okuma dali once doner
  const bc = insp.slice(insp.indexOf('function buildCountry'), insp.indexOf('// v19: ulke panelindeki "Il sinirlari"'));
  assert.ok(bc.indexOf('if (!model.editable) {') < bc.indexOf('provinceActions(code'), 'okuma kipinde il aktarma dugmesi yok');
  assert.match(bc, /label: t\('İl aktar…', 'Transfer provinces…'\), disabled: true, title: provinceTransferBlocked\(\)/);
  const cm = read('public/js/contextmenu.js');
  const plain = cm.slice(cm.indexOf('function plainMapRows'), cm.indexOf('function addRows'));
  assert.equal(plain.includes('provinceRow'), false, 'delege menusunde il satiri yok');
  assert.match(cm.slice(cm.indexOf('export function mapRows')), /provinceRow\(latlng\)/);
  const ui = read('public/js/province-transfer-ui.js');
  assert.equal(/ctx\.op\(/.test(ui), false, 'kayit tek country:batch (sendPlan)');
  assert.match(ui, /await sendPlan\(built\.plan, built\.title, built\.titleEn\)/);
  assert.equal(read('public/js/shortcuts.js').includes('province'), false, 'yeni kisayol yok');
  assert.match(read('public/css/map.css'), /@media \(pointer: coarse\) \{\n {2}\.zm-pt-row, \.zm-pt-opt \{ min-height: 44px; \}/);
  for (const rel of ['public/js/province-transfer.js', 'public/js/province-transfer-ui.js']) {
    const raw = fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
    assert.equal(raw.includes('\r'), false, `${rel} LF`);
    assert.equal(new RegExp(`[${String.fromCharCode(0x2014, 0x201c, 0x201d, 0x2018, 0x2019)}]`).test(raw), false, `${rel} uzun tire ve kivrik tirnak yok`);
  }
});
