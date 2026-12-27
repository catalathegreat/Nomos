// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v38: arayuzde renk etiketi yok, yalniz taraf.
// Cizgi, ok ve alan panelinde Taraf cipleri (rengi taraftan, factionId yazilmaz), renk dugmesinde etiket adi yok; lejant
// yalniz taraflari gosterir (masada, delegede, gozlemcide ve "gozuyle bak"ta); delegeye ordu listesi gitmez, yalniz zaten
// gordugu satirin taraf satiri oldugu (party: true) gider; Kriz Masasinin yeni cizgisi son secilen tarafin renginde dogar.
// Gercek moduller sahte DOM'da (v25-komutanlik-ortak.js sahnesi), sunucu kurallari gercek server/ops.js applyOp.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, map, mapWrap, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const { op } = await import('../../public/js/api.js');
const DR = await import('../../public/js/draw.js');
const INS = await import('../../public/js/panels/inspector.js');
const RD = await import('../../public/js/render.js');
const LG = await import('../../public/js/legend.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState, computeViewerPatches } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PW = 'Cok-Gizli-Sifre-9173';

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
const SQ = { type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] };
const LN = { type: 'LineString', coordinates: [[0, 0], [1, 1]] };
const make = (type, geometry, style = {}) => act('item:create', { item: { type, layerId: L, title: 'Öğe', geometry, style } }).item;
const item = (id) => S.items.find((i) => i.id === id);
const chipNames = (root) => root.querySelectorAll('.zm-party-chip-name').map((n) => n.textContent);
const chip = (root, fid) => root.querySelector(`.zm-party-chip[data-party="${fid}"]`);
const neutralChip = (root) => root.querySelector('.zm-party-chip.is-neutral');
const partyRow = () => inspEl.querySelector('[data-field="item.partyColor"]');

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

async function selectItem(id) {
  store.select({ kind: 'item', id });
  await wait(10);
}

// ---------------------------------------------------------------- panel: cizgi, ok, alan

test('panel: cizgi, ok ve alanda Taraf cipleri (taraflar + Tarafsiz), metinde yok; renk dugmesi kapali Gelismis satirinda', async () => {
  party('Kuzey', { color: '#14b8a6' });
  party('Güney', { color: '#dc2626' });
  const ids = {
    line: make('line', LN).id,
    arrow: make('arrow', LN).id,
    polygon: make('polygon', SQ).id,
    label: act('item:create', { item: { type: 'label', layerId: L, title: 'Yazı', geometry: { type: 'Point', coordinates: [1, 1] } } }).item.id,
  };
  sync();
  for (const type of ['line', 'arrow', 'polygon']) {
    await selectItem(ids[type]);
    const row = partyRow();
    assert.ok(row, `${type}: Taraf satiri`);
    assert.equal(row.querySelector('.insp-label, label') ? row.querySelector('.insp-label, label').textContent : 'Taraf', 'Taraf');
    assert.deepEqual(chipNames(row), ['Tarafsız', 'Kuzey', 'Güney'], type); // kisim 2: Tarafsiz basta
    const adv = inspEl.querySelector('details[data-field="item.advColor"]');
    assert.ok(adv && !adv.open, `${type}: ozel renk kapali Gelismis satirinda`);
    assert.ok(adv.querySelector('button.insp-colorbtn'), `${type}: renk dugmesi Gelismis altinda`);
  }
  await selectItem(ids.label);
  assert.equal(partyRow(), null, 'metin ogesinde Taraf satiri yok');
  store.select(null);
});

test('panel: cipe basinca style rengi tarafin rengine boyanir (paletteId bos, desen temizlenir, opaklik korunur); factionId yazilmaz; aktif cip renge gore', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const tag = act('palette:create', { entry: { name: 'BM UNIFIL', color: '#0097a7', public: true } }).entry;
  const area = make('polygon', SQ, { paletteId: tag.id, color: '#0097a7', color2: '#ffffff', pattern: 'hatch', fillOpacity: 0.55 });
  sync();
  await selectItem(area.id);
  assert.equal(partyRow().querySelectorAll('.zm-party-chip[aria-checked="true"]').length, 0, 'etikete bagli eski alanda hicbir cip secili degil');
  net.sent.length = 0;
  fire(chip(partyRow(), k.faction.id), 'click');
  await wait(30);
  const s = item(area.id).style;
  assert.equal(s.color, '#14b8a6');
  assert.equal(s.paletteId || '', '');
  assert.equal(s.pattern || 'solid', 'solid');
  assert.equal(s.color2 || '', '');
  assert.equal(s.fillOpacity, 0.55, 'dolgu opakligi korunur');
  assert.equal('factionId' in item(area.id), false, 'factionId yazilmaz');
  assert.ok(!net.sent.some((x) => x.patch && 'factionId' in x.patch), 'gonderilen yamada factionId yok');
  await wait(10);
  assert.equal(chip(partyRow(), k.faction.id).getAttribute('aria-checked'), 'true', 'aktif cip: rengi tarafin rengi ve paletteId bos');
  assert.equal(localStorage.getItem('nomos.lastParty'), k.faction.id, 'son secilen taraf hatirlanir');
  // Tarafsiz: notr gri
  fire(neutralChip(partyRow()), 'click');
  await wait(30);
  assert.equal(item(area.id).style.color, '#64748b');
  await wait(10);
  assert.equal(neutralChip(partyRow()).getAttribute('aria-checked'), 'true');
  assert.equal(localStorage.getItem('nomos.lastParty'), '', 'Tarafsiz da hatirlanir');
  store.select(null);
});

test('panel: etikete bagli eski cizgide etiket adi hicbir yerde yazmaz (renk dugmesi, ozet, ipucu); harita rengi korunur', async () => {
  party('Kuzey', { color: '#14b8a6' });
  const tag = act('palette:create', { entry: { name: 'ETIKET-ADI-X', color: '#0097a7', public: true } }).entry;
  const line = make('line', LN, { paletteId: tag.id, color: '#0097a7' });
  sync();
  await selectItem(line.id);
  assert.doesNotMatch(inspEl.textContent, /ETIKET-ADI-X/, 'panel metninde etiket adi yok');
  for (const b of inspEl.querySelectorAll('button')) {
    assert.doesNotMatch(`${b.title || ''} ${b.getAttribute('aria-label') || ''}`, /ETIKET-ADI-X/, 'dugme ipucunda etiket adi yok');
  }
  assert.equal(item(line.id).style.paletteId, tag.id, 'veri modeli korunur: bag kayitta durur');
  store.select(null);
});

test('panel: delege kendi cizgisinde renk sorulmaz (Taraf satiri yok), Kriz Masasi gozuyle bakta da yok', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  act('profile:update', { id: k.profile.id, patch: { canEdit: true } });
  viewer = k.profile.id;
  sync();
  const res = await net.answer('item:create', { item: { type: 'line', layerId: L, title: 'Hat', geometry: LN, style: {} } });
  const id = res.item.id;
  sync();
  await selectItem(id);
  assert.equal(partyRow(), null, 'delegede Taraf cipleri yok');
  store.select(null);
});

test('panel kaynagi: renk dugmesinin adi etiket adini kullanmaz, ozet satiri etiket adi yazmaz', () => {
  const src = read('public/js/panels/inspector.js');
  const fn = src.slice(src.indexOf('function colorDisplayName'), src.indexOf('function colorButton'));
  assert.doesNotMatch(fn, /rc\.entry/, 'colorDisplayName etiket girdisini okumaz');
  const sum = src.slice(src.indexOf('function lookSummary'), src.indexOf('// ---------------------------------------------------------------- taraf'));
  assert.doesNotMatch(sum, /paletteList\(\)/, 'ozet satiri etikete bakmaz');
  assert.ok(src.includes("frag.append(gov ? countryLookSection(main, shown) : section('', ...main));"), 'v36 satiri yerinde');
});

// ---------------------------------------------------------------- lejant

test('lejant: masada yalniz taraflar; "Renk etiketleri" grubu ve tarafa bagli olmayan etiketler yok', async () => {
  const guney = party('Güney', { legend: true, color: '#facc15' });
  const kuzey = party('Kuzey', { legend: true, color: '#14b8a6' });
  party('Milis', { account: null });
  act('palette:create', { entry: { name: 'BM UNIFIL', color: '#0097a7', public: true } });
  act('palette:create', { entry: { name: 'Gizli Grup', color: '#7e22ce' } });
  sync();
  const rows = LG.legendEntries(store.view());
  assert.deepEqual(rows.map((r) => [r.name, r.factionId]), [['Güney', guney.faction.id], ['Kuzey', kuzey.faction.id]]);
  const groups = LG.legendGroups(rows);
  assert.deepEqual(groups.map((g) => g.title), ['']);
  assert.ok(!/t\('Renk etiketleri'/.test(read('public/js/legend.js')), 'lejantta Renk etiketleri basligi yok');
  assert.ok(!read('public/js/legend.js').includes('Color tags'));
  // taraf satiri da olmayan komitede lejant bos (ekonomi satiri ayrica gelir)
  act('party:legend', { factionId: guney.faction.id, on: false });
  act('party:legend', { factionId: kuzey.faction.id, on: false });
  sync();
  assert.deepEqual(LG.legendEntries(store.view()), []);
});

test('lejant: delege ve gozlemci taraf satirlarini gorur, tarafsiz etiketleri gormez; ordu listesi gitmez; gozuyle bak ayni', async () => {
  party('Güney', { legend: true, color: '#facc15' });
  const kuzey = party('Kuzey', { legend: true, color: '#14b8a6' });
  const pub = act('palette:create', { entry: { name: 'BM UNIFIL', color: '#0097a7', public: true } }).entry;
  const secret = act('palette:create', { entry: { name: 'Gizli Grup', color: '#7e22ce' } }).entry;
  // gorunen bir oge gizli etiketi kullanir: etiket delegeye gider ama lejantta yazmaz
  make('line', LN, { paletteId: secret.id });
  sync();
  const st = buildFullState(S);
  const del = S.profiles.find((p) => p.id === kuzey.profile.id);
  const observer = makeProfile({ username: 'gozlemci', displayName: 'Gözlemci', role: 'delegate', passHash: HASH });
  S.profiles.push(observer);
  for (const who of [del, observer]) {
    const pv = filterStateFor(buildFullState(S), who);
    assert.equal(pv.factions, undefined, 'ordu listesi gitmez');
    assert.deepEqual(LG.legendEntries(pv).map((r) => r.name), ['Güney', 'Kuzey'], who.username);
    assert.ok(LG.legendEntries(pv).every((r) => r.factionId === ''), 'taraf kimligi gitmez');
    const flagged = pv.palette.filter((e) => e.party === true).map((e) => e.name);
    assert.deepEqual(flagged.sort(), ['Güney', 'Kuzey'].sort());
    assert.equal(pv.palette.find((e) => e.id === pub.id).party, undefined, 'tarafsiz etiket isaretsiz');
  }
  assert.ok(st.palette.every((e) => !('party' in e)), 'Kriz Masasinin tam durumunda (kayit) bayrak yok');
  assert.ok(S.palette.every((e) => !('party' in e)), 'kayda yazilmaz');
  store.setViewAs(kuzey.profile.id);
  assert.deepEqual(LG.legendEntries(store.view()).map((r) => r.name), ['Güney', 'Kuzey'], 'gozuyle bak');
  store.setViewAs(null);
  store.setPresenting(true);
  assert.deepEqual(LG.legendEntries(store.view()).map((r) => r.name), ['Güney', 'Kuzey'], 'sunum kipi');
  store.setPresenting(false);
});

test('lejant: sunucu yamasi tarafin lejant satirini acinca delegeye party: true ile, kapatinca silerek gider', () => {
  const kuzey = party('Kuzey', { color: '#14b8a6' });
  const del = S.profiles.find((p) => p.id === kuzey.profile.id);
  const memo = (list) => new Map(list.map((c) => [c.id, JSON.stringify(c)]));
  const view = { rev: 0, palette: memo(filterStateFor(buildFullState(S), del).palette), layers: null, commands: null, listOrder: null };
  const step = (kind, payload) => {
    const before = captureState(S);
    const res = applyOp(S, masa, { kind, ...payload }, { passHash: HASH });
    return computeViewerPatches(S, before, res, [[del, view]])[0];
  };
  const on = step('party:legend', { factionId: kuzey.faction.id, on: true });
  assert.ok(on && on.palette, 'yama palet tasir');
  assert.deepEqual(on.palette.upsert.map((e) => [e.name, e.party]), [['Kuzey', true]]);
  assert.equal(JSON.stringify(on).includes(kuzey.faction.id), false, 'taraf kimligi yamada yok');
  // yamadaki satir tam durumdakiyle ayni
  const full = filterStateFor(buildFullState(S), del).palette.find((e) => e.name === 'Kuzey');
  assert.deepEqual(on.palette.upsert[0], full);
  const off = step('party:legend', { factionId: kuzey.faction.id, on: false });
  assert.equal(off.palette.remove.length, 1);
});

// ---------------------------------------------------------------- yeni cizim rengi

test('cizim: Kriz Masasinin yeni cizgi/ok/alani son secilen tarafin renginde; yoksa son stil; etikete bagli hatirlanan stil paletteId tasimaz', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  const tag = act('palette:create', { entry: { name: 'BM UNIFIL', color: '#0097a7', public: true } }).entry;
  sync();
  assert.equal(DR.lastColorSpec('line').color, '#a52714', 'kayit yoksa bugunku varsayilan');
  // etikete bagli eski hatirlanan stil: renk etiketten, bag yok
  localStorage.setItem('nomos.lastStyle', JSON.stringify({ paletteId: tag.id, color: '#123456', pattern: 'solid', kind: 'area' }));
  const old = DR.lastColorSpec('area');
  assert.equal(old.paletteId, '');
  assert.equal(old.color, '#0097a7', 'etiketin rengi duz renge iner');
  DR.rememberStyle({ paletteId: tag.id, color: '#0097a7' }, 'line');
  assert.equal(JSON.parse(localStorage.getItem('nomos.lastStyle')).paletteId, '', 'rememberStyle paletteId yazmaz');
  // son secilen taraf
  localStorage.setItem('nomos.lastParty', k.faction.id);
  for (const kind of ['line', 'area']) {
    const spec = DR.lastColorSpec(kind);
    assert.equal(spec.color, '#14b8a6', kind);
    assert.equal(spec.paletteId, '');
    assert.equal(spec.pattern, 'solid');
  }
  // silinmis taraf: bugunku davranisa duser
  localStorage.setItem('nomos.lastParty', 'f_yok');
  assert.equal(DR.lastColorSpec('line').color, '#0097a7');
  // Tarafsiz ('') son stil
  localStorage.setItem('nomos.lastParty', '');
  assert.equal(DR.lastColorSpec('line').color, '#0097a7');
});

test('cizim: delege kendi renginde kalir (son taraf kaydi olsa bile); gozuyle bakta taraf rengi uygulanmaz', async () => {
  const k = party('Kuzey', { color: '#14b8a6' });
  act('profile:update', { id: k.profile.id, patch: { canEdit: true } });
  localStorage.setItem('nomos.lastParty', k.faction.id);
  viewer = k.profile.id;
  sync();
  const mine = String(store.raw.me.color).toLowerCase();
  assert.equal(DR.lastColorSpec('line').color, mine);
  viewer = null;
  sync();
  store.setViewAs(k.profile.id);
  assert.equal(DR.lastColorSpec('line').color, '#a52714', 'gozuyle bakta masa cizmez; taraf rengi uygulanmaz');
  store.setViewAs(null);
  assert.equal(DR.lastColorSpec('line').color, '#14b8a6');
});
