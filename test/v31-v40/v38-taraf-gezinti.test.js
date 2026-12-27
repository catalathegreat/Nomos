// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v38 kisim 2 (uygulama B2):
//   1. lejantta taraf satirina basinca gezinti: delege ve gozlemci (factionId yok) rengi satirin rengine esit, etiketsiz, duz
//      gorunen ogeleri de bulur (isaret, ok, cizgi, alan); Kriz Masasinda factionId yolu kalir, ek olarak ayni renkteki ok,
//      cizgi ve alan bulunur. "gorunur ogesi yok" yalniz gercekten yoksa.
//   2. ulke ve il panelinde "Renk" yerine Taraf cipleri + kapali "Gelismis: ozel renk"; metin etiketinde yazi rengi kapali
//      "Gelismis" satirinda.
//   3. taraf cipleri: once Tarafsiz ve son secilen en cok 3 taraf; 8'den cok tarafta ad arama kutusu; ok tuslariyla gezinme
//      (roving tabindex, tek Tab duragi).
// Gercek moduller sahte DOM'da (v25-komutanlik-ortak.js sahnesi), sunucu kurallari gercek server/ops.js applyOp.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, map, mapWrap, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const { op } = await import('../../public/js/api.js');
const I = await import('../../public/js/icons.js');
const DR = await import('../../public/js/draw.js');
const INS = await import('../../public/js/panels/inspector.js');
const RD = await import('../../public/js/render.js');
const LG = await import('../../public/js/legend.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PW = 'Cok-Gizli-Sifre-9173';
const HEX = /#[0-9a-fA-F]{6}\b/;

const byId = (id) => { const n = new FakeEl('div'); n.id = id; dom.body.append(n); return n; };
const inspEl = byId('inspector');
byId('right-panel');

let S = null;
let masa = null;
let viewer = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
net.answer = (kind, data) => {
  try {
    const by = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
    const out = applyOp(S, by, { kind, ...data }, { passHash: HASH }).data;
    sync();
    return out;
  } catch (e) { return { error: e.message }; }
};
const fragAppend = FakeEl.prototype.append;
FakeEl.prototype.append = function append(...nodes) { return fragAppend.apply(this, nodes.flatMap((n) => (n && n.isFrag ? [...n.childNodes] : [n]))); };
document.createDocumentFragment = () => { const f = new FakeEl('div'); f.isFrag = true; return f; };
map.invalidateSize = () => {};
const C = { ...ctx(), op };
RD.initRender(C);
try { (await import('../../public/js/countries-core.js')).initCountries(C); } catch { /* sahte Leaflet'te tuval yok */ }
DR.initDraw(C);
INS.initInspector(C);

const party = (name, o = {}) => act('party:create', {
  name, color: '#2563eb', account: { username: `u${Math.random().toString(36).slice(2, 10)}`, password: PW }, faction: {}, ...o,
});
let L = '';
const pt = (x) => ({ type: 'Point', coordinates: [x, x] });
const ln = (x) => ({ type: 'LineString', coordinates: [[x, x], [x + 0.5, x + 0.5]] });
const sq = (x) => ({ type: 'Polygon', coordinates: [[[x, x], [x + 1, x], [x + 1, x + 1], [x, x]]] });
const create = (item) => act('item:create', { item: { layerId: L, title: 'Öğe', ...item } }).item;
const tags = (geoms) => geoms.map((g) => JSON.stringify(g.coordinates).match(/-?\d+(\.\d+)?/)[0]).map(Number).sort((a, b) => a - b);
const chipNames = (root) => root.querySelectorAll('.zm-party-chip-name').map((n) => n.textContent);
const chip = (root, fid) => root.querySelector(`.zm-party-chip[data-party="${fid}"]`);
const neutralChip = (root) => root.querySelector('.zm-party-chip.is-neutral');

beforeEach(async () => {
  modalRoot.replaceChildren();
  mapWrap.replaceChildren();
  dom.toasts.replaceChildren();
  localStorage.clear();
  localStorage.setItem('nomos.lang', 'tr');
  viewer = null;
  store.reset();
  store.setViewAs(null);
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  await wait(2);
});

// ---------------------------------------------------------------- 1. lejant gezintisi

// Kuzey (#14b8a6, lejant acik) ve ayni renkte / farkli renkte ogeler. Koordinat = ogenin etiketi
function legendScene() {
  const kuzey = party('Kuzey', { legend: true, color: '#14b8a6' });
  const guney = party('Güney', { legend: true, color: '#dc2626' });
  const tag = act('palette:create', { entry: { name: 'BM UNIFIL', color: '#0097a7', public: true } }).entry;
  // 1: Kuzey'e bagli ikon (taraf secilerek konmus: rengi tarafin, etiketsiz)
  create({ type: 'marker', icon: { key: 'zm:infantry', color: '#14b8a6' }, geometry: pt(1), factionId: kuzey.faction.id });
  // 2: tarafsiz konmus ama ayni renkte ikon (delegenin kendi ikonu gibi)
  create({ type: 'marker', icon: { key: 'zm:infantry', color: '#14B8A6' }, geometry: pt(2) });
  // 3, 4, 5: taraf cipiyle boyanmis ok, cizgi, alan
  create({ type: 'arrow', style: { color: '#14b8a6' }, geometry: ln(3) });
  create({ type: 'line', style: { color: '#14b8a6' }, geometry: ln(4) });
  create({ type: 'polygon', style: { color: '#14b8a6' }, geometry: sq(5) });
  // 6: ayni renk ama taralı desen (ozel renk): sayilmaz
  create({ type: 'polygon', style: { color: '#14b8a6', color2: '#ffffff', pattern: 'hatch' }, geometry: sq(6) });
  // 7: baska etikete bagli (etiketin rengi farkli): sayilmaz
  create({ type: 'line', style: { paletteId: tag.id, color: '#14b8a6' }, geometry: ln(7) });
  // 8: Guney'in renginde ok: sayilmaz
  create({ type: 'arrow', style: { color: '#dc2626' }, geometry: ln(8) });
  // 9: ayni renkte metin: sayilmaz
  create({ type: 'label', style: { color: '#14b8a6' }, geometry: pt(9) });
  return { kuzey, guney };
}

test('lejant: delege ve gozlemci taraf satirina basinca rengi satirin rengine esit, etiketsiz, duz ogeleri bulur (isaret, ok, cizgi, alan)', async () => {
  const { guney } = legendScene();
  const observer = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'delegate', passHash: HASH });
  S.profiles.push(observer);
  for (const who of [guney.profile.id, observer.id]) {
    viewer = who;
    sync();
    const v = store.view();
    assert.equal((v.factions || []).length, 0, 'ordu listesi gitmez');
    const row = LG.legendEntries(v).find((r) => r.name === 'Kuzey');
    assert.ok(row, 'Kuzey satiri');
    assert.equal(row.factionId, '', 'taraf kimligi yok');
    assert.deepEqual(tags(LG.entryGeometries(v, row)), [1, 2, 3, 4, 5], who);
  }
  viewer = null;
});

test('lejant: gozuyle bakta da ayni gezinti; Kriz Masasinda factionId yolu + ayni renkte ok, cizgi, alan (tarafsiz ikon sayilmaz)', async () => {
  const { kuzey } = legendScene();
  sync();
  const masaRow = LG.legendEntries(store.view()).find((r) => r.name === 'Kuzey');
  assert.equal(masaRow.factionId, kuzey.faction.id);
  assert.deepEqual(tags(LG.entryGeometries(store.view(), masaRow)), [1, 3, 4, 5]);
  store.setViewAs(kuzey.profile.id);
  const v = store.view();
  const row = LG.legendEntries(v).find((r) => r.name === 'Kuzey');
  assert.equal(row.factionId, '');
  assert.deepEqual(tags(LG.entryGeometries(v, row)), [1, 2, 3, 4, 5], 'gozuyle bak');
  store.setViewAs(null);
});

test('lejant: hic eslesen oge yoksa bos (uyari yalniz o zaman); etikete bagli eski oge yine bulunur; gizli katman sayilmaz', async () => {
  const kuzey = party('Kuzey', { legend: true, color: '#14b8a6' });
  create({ type: 'arrow', style: { color: '#dc2626' }, geometry: ln(8) });
  viewer = kuzey.profile.id;
  sync();
  let row = LG.legendEntries(store.view()).find((r) => r.name === 'Kuzey');
  assert.deepEqual(LG.entryGeometries(store.view(), row), [], 'gercekten yok');
  // etiketin kendisine bagli eski oge (v24 yolu)
  viewer = null;
  const tagId = S.factions.find((f) => f.id === kuzey.faction.id).tagId;
  create({ type: 'line', style: { paletteId: tagId, color: '#000000' }, geometry: ln(7) });
  const hidden = act('layer:create', { layer: { name: 'Kapalı', visibility: { mode: 'public' } } }).layer.id;
  act('item:create', { item: { type: 'arrow', layerId: hidden, title: 'Gizli', style: { color: '#14b8a6' }, geometry: ln(6) } });
  viewer = kuzey.profile.id;
  sync();
  row = LG.legendEntries(store.view()).find((r) => r.name === 'Kuzey');
  assert.deepEqual(tags(LG.entryGeometries(store.view(), row)), [6, 7], 'etikete bagli eski oge ve ayni renkte ok');
  store.setLayerShown(hidden, false);
  assert.deepEqual(tags(LG.entryGeometries(store.view(), row)), [7], 'izleyicinin kapattigi katman sayilmaz');
  store.setLayerShown(hidden, true);
  viewer = null;
});

test('lejant: taraf cipiyle boyanmis ulke de bulunur (dolgusu gorunur, etiketsiz, duz); boyasiz ve taralı ulke sayilmaz', async () => {
  const kuzey = party('Kuzey', { legend: true, color: '#14b8a6' });
  const pub = { mode: 'public' };
  act('country:update', { code: 'TUR', patch: { geometry: sq(20), style: { color: '#14b8a6', fillOpacity: 0.35 }, visibility: pub } });
  act('country:update', { code: 'GRC', patch: { geometry: sq(21), style: { color: '#14b8a6', fillOpacity: 0 }, visibility: pub } });
  act('country:update', { code: 'BGR', patch: { geometry: sq(22), style: { color: '#14b8a6', color2: '#ffffff', pattern: 'hatch', fillOpacity: 0.35 }, visibility: pub } });
  sync();
  const masaRow = LG.legendEntries(store.view()).find((r) => r.name === 'Kuzey');
  assert.deepEqual(tags(LG.entryGeometries(store.view(), masaRow)), [20], 'Kriz Masasi');
  viewer = kuzey.profile.id;
  sync();
  const row = LG.legendEntries(store.view()).find((r) => r.name === 'Kuzey');
  assert.deepEqual(tags(LG.entryGeometries(store.view(), row)), [20], 'delege');
  viewer = null;
});

test('lejant kaynagi: uyari metni kalir; satir ipucu ikon demez', () => {
  const src = read('public/js/legend.js');
  assert.ok(src.includes('tarafının görünür öğesi yok'));
  assert.ok(!src.includes('show its icons'));
});

// ---------------------------------------------------------------- 2. ulke, il ve metin paneli

// Sahte ortamda ulke sinirlari yuklenmez: panel ulke degisikligi varken acilir (yalniz ad degismis, boyasiz)
async function selectCountry(code) {
  if (!S.countries[code]) act('country:update', { code, patch: { name: 'Deneme Ülkesi', visibility: { mode: 'public' } } });
  sync();
  store.select({ kind: 'country', id: code });
  await wait(15);
}

test('ulke paneli: Renk satiri yok; Taraf cipleri (Tarafsiz + ordulu taraflar) ve kapali "Gelismis: ozel renk"', async () => {
  party('Kuzey', { color: '#14b8a6' });
  party('Güney', { color: '#dc2626' });
  party('Basın', { faction: null });
  sync();
  await selectCountry('TUR');
  const row = inspEl.querySelector('[data-field="country.party"]');
  assert.ok(row, 'Taraf satiri');
  assert.deepEqual(chipNames(row), ['Tarafsız', 'Kuzey', 'Güney']);
  assert.equal(neutralChip(row).getAttribute('aria-checked'), 'true', 'boyasiz ulke: Tarafsiz secili');
  const labels = inspEl.querySelectorAll('.insp-label').map((n) => n.textContent);
  assert.ok(!labels.includes('Renk'), `Renk satiri yok: ${labels}`);
  const adv = inspEl.querySelector('details[data-field="country.advColor"]');
  assert.ok(adv && !adv.open, 'ozel renk kapali');
  assert.equal(adv.querySelector('summary').textContent, 'Gelişmiş: özel renk');
  assert.ok(adv.querySelector('button.insp-colorbtn'), 'renk dugmesi Gelismis altinda');
  for (const b of row.querySelectorAll('button')) assert.doesNotMatch(`${b.textContent} ${b.title || ''}`, HEX);
  store.select(null);
});

test('ulke paneli: cipe basinca ulkenin rengi tarafin rengi (paletteId bos, duz), factionId ve yeni alan yok; Tarafsiz boyayi kaldirir', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  sync();
  await selectCountry('TUR');
  const beforeOv = JSON.parse(JSON.stringify(S.countries.TUR));
  const before = beforeOv.style;
  net.sent.length = 0;
  fire(chip(inspEl.querySelector('[data-field="country.party"]'), k.faction.id), 'click');
  await wait(30);
  const ov = S.countries.TUR;
  assert.ok(ov, 'ulke degisikligi var');
  assert.equal(ov.style.color, '#14b8a6');
  assert.equal(ov.style.paletteId || '', '');
  assert.equal(ov.style.pattern || 'solid', 'solid');
  assert.ok(ov.style.fillOpacity >= 0.3, 'ilk boyamada dolgu gorunur');
  assert.equal('factionId' in ov, false, 'ulkeye factionId yazilmaz');
  const sent = net.sent.find((x) => x.kind === 'country:update');
  assert.ok(sent && !('factionId' in sent.patch), 'yamada factionId yok');
  assert.deepEqual(Object.keys(sent.patch.style).sort(), Object.keys(before).sort(), 'style yeni alan tasimaz');
  assert.deepEqual(Object.keys(ov).sort(), Object.keys(beforeOv).sort(), 'ulke kaydina yeni alan yazilmaz');
  assert.equal(localStorage.getItem('nomos.lastParty'), k.faction.id, 'son taraf hatirlanir');
  await wait(15);
  assert.equal(chip(inspEl.querySelector('[data-field="country.party"]'), k.faction.id).getAttribute('aria-checked'), 'true');
  // Tarafsiz: boyasiz (varsayilan notr renk, dolgu yok)
  fire(neutralChip(inspEl.querySelector('[data-field="country.party"]')), 'click');
  await wait(30);
  assert.equal(S.countries.TUR.style.color, '#94a3b8');
  assert.equal(S.countries.TUR.style.fillOpacity, 0);
  await wait(15);
  assert.equal(neutralChip(inspEl.querySelector('[data-field="country.party"]')).getAttribute('aria-checked'), 'true');
  store.select(null);
});

test('ulke paneli: ozel renkte (taralı) hicbir cip secili degil', async () => {
  party('Kuzey', { color: '#14b8a6' });
  act('country:update', { code: 'TUR', patch: { style: { color: '#14b8a6', color2: '#ffffff', pattern: 'hatch', fillOpacity: 0.4 }, visibility: { mode: 'public' } } });
  sync();
  await selectCountry('TUR');
  const row = inspEl.querySelector('[data-field="country.party"]');
  assert.equal(row.querySelectorAll('.zm-party-chip[aria-checked="true"]').length, 0);
  store.select(null);
});

test('metin etiketi: yazi rengi on yuzde sorulmaz, kapali "Gelismis: yazi rengi" satirinda (Kriz Masasi ve delege)', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const lab = create({ type: 'label', geometry: pt(1) });
  sync();
  store.select({ kind: 'item', id: lab.id });
  await wait(10);
  const labels = () => inspEl.querySelectorAll('.insp-label').map((n) => n.textContent);
  assert.ok(!labels().includes('Yazı rengi'), `on yuzde Yazi rengi yok: ${labels()}`);
  let adv = inspEl.querySelector('details[data-field="item.advColor"]');
  assert.ok(adv && !adv.open);
  assert.equal(adv.querySelector('summary').textContent, 'Gelişmiş: yazı rengi');
  assert.ok(adv.querySelector('button.insp-colorbtn'));
  // varsayilan degismez: yeni metin acik renk yazi (normalizeStyle varsayilani)
  assert.equal(String(S.items.find((i) => i.id === lab.id).style.color).toLowerCase(), '#f8fafc');
  store.select(null);
  // delege kendi metninde
  act('profile:update', { id: k.profile.id, patch: { canEdit: true } });
  viewer = k.profile.id;
  sync();
  const res = await net.answer('item:create', { item: { type: 'label', layerId: L, title: 'Not', geometry: pt(2) } });
  sync();
  store.select({ kind: 'item', id: res.item.id });
  await wait(10);
  assert.ok(!labels().includes('Yazı rengi'), 'delege on yuzde renk gormez');
  adv = inspEl.querySelector('details[data-field="item.advColor"]');
  assert.ok(adv && !adv.open, 'delegede de kapali Gelismis');
  store.select(null);
  viewer = null;
});

test('inspector kaynagi: v36 satiri yerinde; ulke "Renk" fieldRow kalkti', () => {
  const src = read('public/js/panels/inspector.js');
  assert.ok(src.includes("frag.append(gov ? countryLookSection(main, shown) : section('', ...main));"));
  assert.ok(!src.includes("main.push(fieldRow(t('Renk', 'Color')"), 'ulke Renk satiri yok');
  assert.ok(!src.includes("return [fieldRow(t('Yazı rengi', 'Text color'), row)]"), 'metin yazi rengi on yuzde yok');
});

// ---------------------------------------------------------------- 3. cip sirasi, arama, klavye

const P = (n) => Array.from({ length: n }, (_, i) => ({ factionId: `f${i + 1}`, name: `Taraf ${i + 1}`, color: `#1${String(i).padStart(5, '0')}`, mark: '' }));

test('cipler: Tarafsiz en basta; son secilen en cok 3 taraf (en yenisi once) onde, kalanlar kendi sirasiyla', () => {
  const list = [{ factionId: 'k', name: 'Kuzey', color: '#14b8a6' }, { factionId: 'g', name: 'Güney', color: '#dc2626' }, { factionId: 'd', name: 'Doğu', color: '#7c3aed' }, { factionId: 'b', name: 'Batı', color: '#f59e0b' }, { factionId: 'o', name: 'Orta', color: '#0ea5e9' }];
  let c = I.partyChips({ parties: list, selected: '' });
  assert.deepEqual(chipNames(c.el), ['Tarafsız', 'Kuzey', 'Güney', 'Doğu', 'Batı', 'Orta']);
  fire(chip(c.el, 'd'), 'click');
  fire(chip(c.el, 'b'), 'click');
  fire(chip(c.el, 'o'), 'click');
  fire(chip(c.el, 'g'), 'click');
  assert.deepEqual(JSON.parse(localStorage.getItem('nomos.recentParties')), ['g', 'o', 'b'], 'en cok 3, en yenisi once');
  c = I.partyChips({ parties: list, selected: 'g' });
  assert.deepEqual(chipNames(c.el), ['Tarafsız', 'Güney', 'Orta', 'Batı', 'Kuzey', 'Doğu']);
  // Tarafsiz secimi listeyi bozmaz; silinmis taraf atlanir
  fire(neutralChip(c.el), 'click');
  c = I.partyChips({ parties: list.filter((p) => p.factionId !== 'o'), selected: '' });
  assert.deepEqual(chipNames(c.el), ['Tarafsız', 'Güney', 'Batı', 'Kuzey', 'Doğu']);
  // liste bossa ortak son taraf anahtari tohumlar
  localStorage.removeItem('nomos.recentParties');
  localStorage.setItem('nomos.lastParty', 'b');
  c = I.partyChips({ parties: list, selected: '' });
  assert.deepEqual(chipNames(c.el).slice(0, 2), ['Tarafsız', 'Batı']);
});

test('cipler: 8 tarafta arama yok, 9 tarafta ad arama kutusu; yazinca suzer (Turkce harf farki gozetmez), Enter ilk eslesen cipi secer', () => {
  assert.equal(I.partyChips({ parties: P(8) }).el.querySelector('.zm-party-search'), null, '8 tarafta arama yok');
  const list = [...P(8), { factionId: 'ist', name: 'İstanbul Konseyi', color: '#123456' }];
  const picks = [];
  const c = I.partyChips({ parties: list, selected: '', onPick: (fid) => picks.push(fid) });
  const search = c.el.querySelector('input.zm-party-search');
  assert.ok(search, 'arama kutusu');
  assert.equal(search.getAttribute('aria-label'), 'Taraf ara');
  assert.ok(c.el.querySelector('.zm-party-chips[role="radiogroup"]'), 'cip grubu ayni');
  const visible = () => c.el.querySelectorAll('.zm-party-chip').filter((b) => !b.hidden).map((b) => b.dataset.party);
  search.value = 'istan';
  fire(search, 'input');
  assert.deepEqual(visible(), ['ist'], 'İ/i farki gozetilmez');
  search.value = 'taraf 1';
  fire(search, 'input');
  assert.deepEqual(visible(), ['f1']);
  const { prevented } = fire(search, 'keydown', { key: 'Enter' });
  assert.ok(prevented);
  assert.deepEqual(picks, ['f1'], 'Enter ilk eslesen');
  assert.equal(c.value(), 'f1');
  search.value = 'yok-boyle';
  fire(search, 'input');
  assert.deepEqual(visible(), []);
  assert.equal(c.el.querySelector('.zm-party-none').hidden, false, 'eslesen yok notu');
  fire(search, 'keydown', { key: 'Enter' });
  assert.deepEqual(picks, ['f1'], 'eslesme yoksa Enter bir sey secmez');
  // Esc once aramayi temizler, pencereyi kapatmaz
  const esc = fire(search, 'keydown', { key: 'Escape' });
  assert.ok(esc.prevented);
  assert.equal(search.value, '');
  assert.equal(visible().length, 10);
  assert.doesNotMatch(c.el.textContent, HEX);
});

test('cipler: grup tek Tab duragi (roving tabindex); ok tuslari, Home ve End gezer, secmez; suzgecte gizli cip atlanir', () => {
  const picks = [];
  const c = I.partyChips({ parties: P(9), selected: 'f2', onPick: (fid) => picks.push(fid) });
  const grp = c.el.querySelector('.zm-party-chips');
  const chips = () => grp.querySelectorAll('.zm-party-chip');
  const stops = () => chips().filter((b) => b.getAttribute('tabindex') === '0').map((b) => b.dataset.party);
  assert.deepEqual(stops(), ['f2'], 'secili cip tek durak');
  assert.equal(chips().filter((b) => b.getAttribute('tabindex') === '-1').length, chips().length - 1);
  const start = chip(grp, 'f2');
  const r = fire(grp, 'keydown', { key: 'ArrowRight', target: start });
  assert.ok(r.prevented);
  assert.equal(document.activeElement, chip(grp, 'f3'));
  assert.deepEqual(stops(), ['f3'], 'durak odakla gezer');
  fire(grp, 'keydown', { key: 'ArrowLeft', target: chip(grp, 'f3') });
  fire(grp, 'keydown', { key: 'ArrowLeft', target: chip(grp, 'f2') });
  fire(grp, 'keydown', { key: 'ArrowLeft', target: chip(grp, 'f1') });
  assert.equal(document.activeElement, neutralChip(grp), 'Tarafsiz en basta');
  fire(grp, 'keydown', { key: 'ArrowLeft', target: neutralChip(grp) });
  assert.equal(document.activeElement, chip(grp, 'f9'), 'basa sarar');
  fire(grp, 'keydown', { key: 'Home', target: chip(grp, 'f9') });
  assert.equal(document.activeElement, neutralChip(grp));
  fire(grp, 'keydown', { key: 'End', target: neutralChip(grp) });
  assert.equal(document.activeElement, chip(grp, 'f9'));
  assert.deepEqual(picks, [], 'ok tuslari secmez');
  // suzgec: gizli cip atlanir, durak gorunen cipte
  const search = c.el.querySelector('.zm-party-search');
  search.value = 'taraf 9';
  fire(search, 'input');
  assert.deepEqual(stops(), ['f9']);
  fire(grp, 'keydown', { key: 'ArrowRight', target: chip(grp, 'f9') });
  assert.equal(document.activeElement, chip(grp, 'f9'), 'tek gorunen cipte kalir');
  // arama kutusundan asagi ok ilk gorunen cipe
  fire(search, 'keydown', { key: 'ArrowDown' });
  assert.equal(document.activeElement, chip(grp, 'f9'));
  // secim duragi secili cipe tasir
  fire(chip(grp, 'f9'), 'click');
  assert.deepEqual(picks, ['f9']);
  assert.deepEqual(stops(), ['f9']);
});

test('cipler: panel ve secicide ayni sira (Tarafsiz basta); 8 taraftan coklu panelde arama kutusu', async () => {
  for (let i = 1; i <= 9; i += 1) party(`Ordu ${i}`, { color: `#2${String(i).padStart(5, '0')}` });
  const line = create({ type: 'line', style: { color: '#a52714' }, geometry: ln(1) });
  sync();
  store.select({ kind: 'item', id: line.id });
  await wait(10);
  const row = inspEl.querySelector('[data-field="item.partyColor"]');
  assert.ok(row.querySelector('input.zm-party-search'), 'panelde arama');
  assert.equal(chipNames(row)[0], 'Tarafsız');
  store.select(null);
});

test('CSS: arama kutusu ve cipler telefonda 44 px, tasmaz', () => {
  const css = read('public/css/icons-io.css');
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
  assert.match(phone, /\.zm-party-search \{ min-height: 44px; max-width: none;/);
  assert.match(phone, /\.zm-party-chip \{ max-width: 100%; \}/);
  assert.match(css, /\.zm-party-search \{ box-sizing: border-box; width: 100%;/);
  assert.match(css, /\.zm-party-pick \{[^}]*min-width: 0;[^}]*\}/);
  assert.ok(!read('public/css/sections.css').includes('Renk etiketleri alt basligi'), 'lejant yorumu duzeldi');
});
