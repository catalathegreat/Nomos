// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v24 taraf arayuzu, ikinci kol (K3b): gorunurluk
// listelerinde taraf satiri, iliski dugmeleri, lejant, toplu ekleme, eslestirme, ayirma ve "Birlik koy". Gercek moduller
// sahte DOM ile calisir; gonderilen islemler gercek server/ops.js applyOp ile uygulanir (docs/tasarim-v24/taraf-tasarim.md
// 5, 7, 8, 10, 11; akis.md 4.7).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { installFakeDom, fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
const raw = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');
const read = (rel) => raw(rel).replace(/\r\n/g, '\n');

const dom = installFakeDom();
globalThis.innerWidth = 1440;
globalThis.innerHeight = 900;
const modalRoot = new FakeEl('div');
modalRoot.id = 'modal-root';
const mapWrap = new FakeEl('div');
mapWrap.id = 'map-wrap';
dom.body.append(modalRoot, mapWrap);
// Sahte pencere koku: modal() en ustteki pencereyi lastElementChild ile tanir
Object.defineProperty(FakeEl.prototype, 'lastElementChild', { get() { const c = this.children; return c[c.length - 1] || null; }, configurable: true });
FakeEl.prototype.before = function before(...nodes) { for (const n of nodes) this.parentNode.insertBefore(n, this); };
FakeEl.prototype.after = function after(...nodes) { for (const n of nodes.reverse()) this.parentNode.insertBefore(n, this.nextSibling); };

const { setLang } = await import('../../shared/i18n.js');
const { store } = await import('../../public/js/store.js');
const { connectSocket, disconnectSocket } = await import('../../public/js/api.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const P = await import('../../shared/party.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const PW = 'Cok-Gizli-Sifre-9173';
const wait = (ms = 5) => new Promise((r) => { setTimeout(r, ms); });
const texts = (root, sel) => root.querySelectorAll(sel).map((n) => n.textContent);
const field = (root, f) => root.querySelector(`[data-field="${f}"]`);
const pt = (lng = 35.5, lat = 33.9) => ({ type: 'Point', coordinates: [lng, lat] });

// ---------------------------------------------------------------- sahne: gercek oturum, sahte soket

let S = null; // oturum
let masa = null;
let sent = []; // gonderilen islemler
let failNext = null; // (kind, yuk) -> { error, errorEn } | 'timeout' | 'late' | null
const act = (kind, payload = {}, by = masa) => applyOp(S, by, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };

globalThis.io = () => {
  const on = {};
  return {
    connected: true, auth: {}, io: { opts: { query: {} } },
    on: (ev, fn) => { on[ev] = fn; }, close() {}, disconnect() {}, removeAllListeners() {},
    emit: (ev, body, ack) => {
      const { kind, ...yuk } = body;
      sent.push({ kind, ...yuk });
      const f = failNext ? failNext(kind, yuk) : null;
      if (f === 'timeout') return;
      if (f && f !== 'late') { ack({ ok: false, ...f }); return; }
      let data;
      try { data = act(kind, yuk); } catch (e) { ack({ ok: false, error: e.message, errorEn: e.messageEn }); return; }
      sync();
      if (f !== 'late') ack({ ok: true, data });
    },
  };
};

beforeEach(() => {
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  sent = [];
  failNext = null;
  modalRoot.replaceChildren();
  mapWrap.replaceChildren();
  dom.toasts.replaceChildren();
  localStorage.clear();
  setLang('tr', { reload: false });
  disconnectSocket();
  connectSocket('jeton');
  store.setViewAs(null);
  store.setTool('select');
  sync();
  store.setConnected(true);
});

const party = (name, o = {}) => act('party:create', {
  name, color: '#2563eb', account: { username: `u${Math.random().toString(36).slice(2, 10)}`, password: PW }, faction: {}, ...o,
});
const layer = (mode = 'admin') => act('layer:create', { layer: { name: 'Katman', visibility: { mode } } }).layer;
const modalBox = () => modalRoot.children[modalRoot.children.length - 1] || null;
const footBtn = (text) => modalBox().querySelectorAll('.modal-foot button').find((b) => b.textContent.includes(text));
const toastText = () => dom.toasts.textContent;

// ================================================================ rozet ve iliski dugmeleri

test('rozet: kartin komitede benzersiz harfi yazilir, renk --id ile gider', async () => {
  const { cardBadge } = await import('../../public/js/idbadge.js');
  const b = cardBadge({ name: 'Iraq', mark: 'IQ', color: '#14b8a6' }, 'sm');
  assert.equal(b.textContent, 'IQ');
  assert.equal(b.style.props['--id'], '#14b8a6');
  assert.ok(b.classList.contains('sm') && b.classList.contains('party-badge'));
  assert.equal(b.getAttribute('aria-hidden'), 'true');
});

test('iliski: dort yazili dugme, secili aria-checked; oklar yalniz odagi gezdirir, tik ve bosluk secer; renk yok', async () => {
  const R = await import('../../public/js/panels/party-relation.js');
  const picked = [];
  const seg = R.relationRow({ id: 'r.a.b', name: 'Kuzey / Güney', value: 'neutral', onPick: (k) => picked.push(k) });
  dom.body.append(seg);
  assert.equal(seg.querySelector('[role=radiogroup]').getAttribute('aria-labelledby'), seg.querySelector('.party-rel-name').id);
  const btns = seg.querySelectorAll('button');
  assert.deepEqual(btns.map((b) => b.textContent), ['Dost', 'Tarafsız', 'Ateşkes', 'Düşman']);
  assert.deepEqual(btns.map((b) => b.getAttribute('aria-checked')), ['false', 'true', 'false', 'false']);
  assert.deepEqual(btns.map((b) => b.getAttribute('tabindex')), ['-1', '0', '-1', '-1'], 'tek sekme duragi');
  assert.deepEqual(btns.map((b) => b.dataset.field), ['r.a.b.ally', 'r.a.b.neutral', 'r.a.b.ceasefire', 'r.a.b.hostile']);
  btns[1].focus();
  fire(btns[1], 'keydown', { key: 'ArrowRight' });
  assert.equal(document.activeElement, btns[2]);
  fire(btns[2], 'keydown', { key: 'ArrowRight' });
  fire(btns[3], 'keydown', { key: 'ArrowRight' });
  assert.equal(document.activeElement, btns[0], 'bastan');
  assert.deepEqual(picked, [], 'gezinmek islem gondermez');
  fire(btns[1], 'click');
  assert.deepEqual(picked, [], 'secili olan yeniden gonderilmez');
  fire(btns[3], 'click');
  assert.deepEqual(picked, ['hostile']);
  assert.ok(btns.every((b) => !Object.keys(b.style.props).length), 'hicbir iliskinin rengi yok');
  seg.remove();
});

// ================================================================ gorunurluk: taraf satiri

test('gorunurluk listesi: tarafin tek satiri girislerini birlikte isaretler; uc durum; ok acinca tek tek', async () => {
  const V = await import('../../public/js/panels/party-visibility.js');
  const kuzey = party('Kuzey Cumhuriyeti');
  const iki = party('', { name: '', faction: { id: kuzey.faction.id }, account: { username: 'kuzey_istihbarat', password: PW, displayName: 'Kuzey İstihbarat' } });
  const basin = party('Basın', { faction: null, color: '#64748b' });
  sync();
  const calls = [];
  const pick = V.partyVisibilityPicker({ state: store.raw, profileIds: [], prefix: 'vis', onChange: (ids) => calls.push(ids) });
  dom.body.append(pick.node);
  assert.deepEqual(texts(pick.node, '.pv-name'), ['Kuzey Cumhuriyeti', 'Basın']);
  assert.equal(field(pick.node, `vis-p-${kuzey.profile.id}`), null, 'kapali gelir');
  let main = field(pick.node, `vis-c-${kuzey.faction.id}`);
  assert.equal(main.checked, false);
  main.focus();
  main.checked = true;
  fire(main, 'change');
  assert.deepEqual(calls.at(-1), [kuzey.profile.id, iki.profile.id]);
  main = field(pick.node, `vis-c-${kuzey.faction.id}`);
  assert.equal(document.activeElement, main, 'odak ayni kutuda kalir');
  assert.equal(main.checked, true);
  assert.match(pick.node.textContent, /2\/2 giriş/);
  // ok acar, tek tek
  fire(field(pick.node, `vis-x-${kuzey.faction.id}`), 'click');
  assert.equal(field(pick.node, `vis-x-${kuzey.faction.id}`).getAttribute('aria-expanded'), 'true');
  const one = field(pick.node, `vis-p-${iki.profile.id}`);
  one.checked = false;
  fire(one, 'change');
  assert.deepEqual(calls.at(-1), [kuzey.profile.id]);
  main = field(pick.node, `vis-c-${kuzey.faction.id}`);
  assert.equal(main.indeterminate, true, 'ucuncu durum');
  assert.equal(main.checked, false);
  assert.match(pick.node.textContent, /1\/2 giriş/);
  main.checked = true; // belirsizken tik: hepsi
  fire(main, 'change');
  assert.deepEqual(calls.at(-1), [kuzey.profile.id, iki.profile.id]);
  // tek girisli tarafin oku yok, kutu dogrudan o giris
  assert.equal(field(pick.node, `vis-x-${basin.profile.id}`), null);
  const b = field(pick.node, `vis-c-${basin.profile.id}`);
  b.checked = true;
  fire(b, 'change');
  assert.deepEqual(calls.at(-1), [kuzey.profile.id, iki.profile.id, basin.profile.id]);
  pick.node.remove();
});

test('gorunurluk istisnalari: istihbaratli tarafin toplu kutusu kapali (kesin sayi acilmaz); koalisyon girisi yalniz kendi kartinda', async () => {
  const V = await import('../../public/js/panels/party-visibility.js');
  const kuzey = party('Kuzey');
  const iki = party('', { name: '', faction: { id: kuzey.faction.id }, account: { username: 'kuzey_iki', password: PW } });
  const guney = party('Güney');
  const dogu = party('Doğu', { account: null });
  act('party:link', { links: [{ factionId: dogu.faction.id, profileIds: [guney.profile.id] }] });
  const l = layer();
  const it = act('item:create', { item: { type: 'marker', layerId: l.id, geometry: pt(), factionId: dogu.faction.id } }).item;
  act('intel:reveal', { itemId: it.id, factionId: kuzey.faction.id });
  // istihbaratta yalniz ilk giris kalsin: ikinci giris sonradan eklenmis gibi
  const live = S.items.find((x) => x.id === it.id);
  live.intel = { profiles: [kuzey.profile.id], groups: [] };
  live.visibility = { mode: 'custom', allowedProfiles: [kuzey.profile.id], allowedGroups: [] };
  sync();
  const calls = [];
  const item = store.rawItem(it.id);
  const pick = V.partyVisibilityPicker({ state: store.raw, profileIds: [kuzey.profile.id], item, prefix: 'vis', onChange: (ids) => calls.push(ids) });
  dom.body.append(pick.node);
  const main = field(pick.node, `vis-c-${kuzey.faction.id}`);
  assert.equal(main.disabled, true, 'toplu isaret kapali');
  assert.match(pick.node.textContent, /İstihbaratla açıldı; girişleri tek tek seçin/);
  main.checked = true;
  fire(main, 'change');
  assert.deepEqual(calls, [], 'kapali kutu hicbir sey gondermez');
  // "Tumunu sec" de bu tarafi atlar
  assert.deepEqual(pick.selectAll(), [kuzey.profile.id, guney.profile.id]);
  // tek tek secilebilir
  fire(field(pick.node, `vis-x-${kuzey.faction.id}`), 'click');
  const second = field(pick.node, `vis-p-${iki.profile.id}`);
  second.checked = true;
  fire(second, 'change');
  assert.ok(calls.at(-1).includes(iki.profile.id));
  // Dogu: girisi Guney kartinda tam; satir salt okunur
  const east = field(pick.node, `vis-c-${dogu.faction.id}`);
  assert.equal(east.disabled, true);
  assert.match(pick.node.textContent, /Girişi Güney kartında/);
  fire(field(pick.node, `vis-x-${dogu.faction.id}`), 'click');
  assert.equal(field(pick.node, `vis-p-${guney.profile.id}-${dogu.faction.id}`).disabled, true, 'salt okunur');
  assert.match(pick.node.textContent, /Güney kartında seçilir/);
  pick.node.remove();
});

test('gorunurluk: istihbaratli uyesi olan grup "Tumunu sec"e girmez; coklu secimde istihbarat listeleri birlesir', async () => {
  const V = await import('../../public/js/panels/party-visibility.js');
  const kuzey = party('Kuzey', { group: { name: 'Kabine A' } });
  const guney = party('Güney', { group: { name: 'Kabine B' } });
  sync();
  const items = [{ intel: { profiles: [kuzey.profile.id] } }, { intel: null }, {}];
  const u = V.intelUnion(items);
  assert.deepEqual(u.intel.profiles, [kuzey.profile.id]);
  assert.deepEqual(V.selectableGroupIds(store.raw, u), [guney.group.id]);
  assert.deepEqual(V.selectableGroupIds(store.raw, null).sort(), [kuzey.group.id, guney.group.id].sort());
  assert.deepEqual(V.selectableGroupIds(store.raw, { intel: { profiles: [], groups: [guney.group.id] } }), [kuzey.group.id]);
});

test('gorunurluk secicileri: dort yuzey ayni parcayi kullanir', () => {
  for (const rel of ['inspector', 'layers', 'multisel-panel', 'updates']) {
    const src = read(`public/js/panels/${rel}.js`);
    assert.ok(src.includes("from '../yardimcilar/party-visibility.js'"), rel);
    assert.ok(src.includes('partyVisibilityPicker({'), rel);
  }
  // bayt: CRLF dosyalar CRLF, LF dosyalar LF
  for (const rel of ['inspector', 'layers', 'profiles', 'log']) assert.ok(!/[^\r]\n/.test(raw(`public/js/panels/${rel}.js`)), `${rel} CRLF`);
  for (const rel of ['war', 'multisel-panel', 'updates', 'party-visibility', 'party-relation', 'party-bulk', 'party-match', 'party-place', 'party-legend']) {
    assert.ok(!raw(`public/js/panels/${rel}.js`).includes('\r'), `${rel} LF`);
  }
});

// ================================================================ lejant

test('lejant: masada yalniz taraflar (SPEC-v38: Renk etiketleri grubu yok); delegede ve gozuyle bakta da taraf satirlari, kimliksiz', async () => {
  const L2 = await import('../../public/js/legend.js');
  const guney = party('Güney', { legend: true, color: '#facc15' });
  const kuzey = party('Kuzey', { legend: true, color: '#14b8a6' });
  party('Milis', { account: null });
  act('palette:create', { entry: { name: 'BM UNIFIL', color: '#0097a7', public: true } });
  act('palette:create', { entry: { name: 'Gizli Grup', color: '#7e22ce' } });
  sync();
  const rows = L2.legendEntries(store.view());
  assert.deepEqual(rows.map((r) => [r.name, r.factionId]), [['Güney', guney.faction.id], ['Kuzey', kuzey.faction.id]]);
  assert.deepEqual(L2.legendGroups(rows).map((g) => [g.title, g.rows.map((r) => r.name)]), [['', ['Güney', 'Kuzey']]]);
  // gizli etikete cevrilmis bag taraf satiri degildir
  const fake = { ...store.view(), palette: store.view().palette.map((e) => (e.name === 'Kuzey' ? { ...e, public: false } : e)) };
  assert.deepEqual(L2.legendEntries(fake).map((r) => r.name), ['Güney']);
  assert.deepEqual(L2.legendGroups([]), []);
  // delege: ordu listesi gitmez; taraf satirlari party: true ile gelir, kimlik tasimaz
  const pv = filterStateFor(buildFullState(S), S.profiles.find((p) => p.id === kuzey.profile.id));
  assert.equal(pv.factions, undefined);
  const drows = L2.legendEntries(pv);
  assert.deepEqual(drows.map((r) => r.name), ['Güney', 'Kuzey']);
  assert.ok(drows.every((r) => r.factionId === ''));
  assert.deepEqual(L2.legendGroups(drows).map((g) => g.title), ['']);
  store.setViewAs(kuzey.profile.id);
  assert.deepEqual(L2.legendEntries(store.view()).map((r) => [r.name, r.factionId]), [['Güney', ''], ['Kuzey', '']]);
  store.setViewAs(null);
});

test('lejant satiri: masada tarafin ikonlari (factionId) gezilir; delegede taraf bilgisi yok, yalniz etiket', async () => {
  const L2 = await import('../../public/js/legend.js');
  const kuzey = party('Kuzey', { legend: true });
  const l = layer('public');
  act('item:create', { item: { type: 'marker', layerId: l.id, geometry: pt(35, 33), factionId: kuzey.faction.id } });
  act('item:create', { item: { type: 'marker', layerId: l.id, geometry: pt(36, 34) } });
  sync();
  const row = L2.legendEntries(store.view())[0];
  assert.deepEqual(L2.entryGeometries(store.view(), row).map((g) => g.coordinates), [[35, 33]]);
  store.setLayerShown(l.id, false);
  assert.deepEqual(L2.entryGeometries(store.view(), row), [], 'kapali katman gezilmez');
  store.setLayerShown(l.id, true);
  const pv = filterStateFor(buildFullState(S), S.profiles.find((p) => p.id === kuzey.profile.id));
  assert.equal(pv.items.length, 2);
  assert.deepEqual(L2.entryGeometries(pv, L2.legendEntries(pv)[0]), [], 'delegede gorunur oge yok');
});

test('Lejantta goster: acarken uyari ve onay, ilk odak Vazgec; kapatirken sorulmaz; menude isaret', async () => {
  const G = await import('../../public/js/panels/party-legend.js');
  const kuzey = party('Kuzey');
  sync();
  const card = () => P.partyCards(store.raw)[0];
  let m = G.legendMenuItem(card());
  assert.equal(m.checked, false);
  const no = G.setPartyLegend(card(), true);
  await wait();
  fire(footBtn('Vazgeç'), 'click');
  assert.equal(await no, false);
  assert.deepEqual(sent, [], 'vazgecilince islem yok');
  const open = G.setPartyLegend(card(), true);
  await wait();
  assert.match(modalBox().textContent, /Adı ve rengi herkesin lejantında yazar; o renkteki ikonu gören, kime ait olduğunu anlar\./);
  assert.equal(document.activeElement.textContent, 'Vazgeç');
  assert.deepEqual(sent, [], 'onaydan once islem yok');
  fire(footBtn('Lejantta göster'), 'click');
  await open;
  assert.deepEqual(sent, [{ kind: 'party:legend', factionId: kuzey.faction.id, on: true }]);
  assert.equal(card().legend, true);
  m = G.legendMenuItem(card());
  assert.equal(m.checked, true);
  await G.setPartyLegend(card(), false);
  assert.deepEqual(sent.at(-1), { kind: 'party:legend', factionId: kuzey.faction.id, on: false });
  assert.equal(modalRoot.children.length, 0);
  assert.equal(G.legendMenuItem({ army: false }), null, 'ordusuz tarafin lejanti yok');
});

// ================================================================ Savas: iliskiler, renk, acilisi geri alma

test('Savas: cift karti rozetli ve dort dugmeli; tek degisiklik faction:relation, renk tek party:update', async () => {
  const pane = new FakeEl('div');
  pane.id = 'panel-war';
  dom.body.append(pane);
  const W = await import('../../public/js/panels/war.js');
  const a = party('Iran', { color: '#2563eb' });
  const b = party('Iraq', { color: '#facc15' });
  sync();
  W.initWarPanel();
  await wait(30);
  const row = pane.querySelector('.party-rel');
  assert.deepEqual(texts(row, '.party-badge'), ['IR', 'IQ']);
  assert.match(row.textContent, /Iran \/ Iraq/);
  assert.equal(row.querySelectorAll('select').length, 0);
  fire(field(pane, `r.${a.faction.id}.${b.faction.id}.hostile`), 'click');
  await wait(30);
  assert.deepEqual(sent.at(-1), { kind: 'faction:relation', a: a.faction.id, b: b.faction.id, relation: 'hostile' });
  assert.equal(field(pane, `r.${a.faction.id}.${b.faction.id}.hostile`).getAttribute('aria-checked'), 'true');
  const src = read('public/js/panels/war.js');
  // SPEC-v36 6.6: renk, ad ve silme yalniz Taraflar sekmesinde (party-delete.js); Savas'ta renk secici yok
  assert.ok(!src.includes('openColorPicker') && !src.includes("'party:update'"));
  assert.ok(read('public/js/panels/party-delete.js').includes("op('party:update', { factionId: card.factionId, patch: { color } })"));
  assert.ok(!/item:update', \{ id: it\.id, patch: \{ icon/.test(src), 'ikon basina islem yok');
  assert.ok(field(pane, 'act.toParties'), 'Taraflar sekmesine goturen bag');
  pane.remove();
});

test('acilisi geri alma onayi: ortak girisi olan oteki taraf da yazilir (E19)', async () => {
  const W = await import('../../public/js/panels/war.js');
  assert.match(W.concealConfirmText({ name: 'Üs', faction: 'A', lose: ['x'], also: ['B'] }), /B tarafı da kaybeder/);
  setLang('en', { reload: false });
  assert.match(W.concealConfirmText({ name: 'Base', faction: 'A', lose: ['x'], also: ['B', 'C'] }), /B, C lose it too/);
  setLang('tr', { reload: false });
  assert.doesNotMatch(W.concealConfirmText({ name: 'Üs', faction: 'A', lose: ['x'] }), /da kaybeder/);
  assert.ok(read('public/js/panels/war.js').includes('concealAlso(store.raw, item, f.id)'));
});

// ================================================================ toplu ekleme

// profiles.js openBulkAdd'in yaptigi: gonderen sendBulk, sifre sabit sirayla
let pwSeq = 0;
const bulkDeps = (B, extra = {}) => ({ send: (rows, o) => B.sendBulk(rows, o), password: () => `uretilen${++pwSeq}`, ...extra });
const type = (root, sel, value) => { const n = root.querySelector(sel); n.value = value; fire(n, 'input'); return n; };

test('v38 T2: toplu eklemede acilan kabineler renk sormaz ve art arda ayni tonu almaz', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const { bulkRows, PARTY_TONES } = await import('../../shared/party.js');
  act('group:create', { group: { name: 'Eski', color: '#2563eb' } });
  sync();
  const rows = bulkRows('a1:gizli1:Bir:Kabine A\nb2:gizli2:İki:Kabine B\nc3:gizli3:Üç:Kabine C', store.raw, { lang: 'tr' });
  await B.sendBulk(rows, { createGroups: true });
  const made = sent.filter((x) => x.kind === 'group:create').map((x) => x.group.color);
  assert.equal(made.length, 3);
  assert.ok(made.every((c) => PARTY_TONES.some((x) => x.hex === c)));
  assert.equal(new Set(made).size, 3, 'kabineler ayri ton');
  assert.ok(!made.includes('#2563eb'), 'var olan kabinenin rengi verilmez');
});

test('toplu ekleme: onizleme, dugme sayisi; hatali satir otekileri durdurmaz ve kutuda kalir; iliski tek islem', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  party('Kuzey Cumhuriyeti', { account: { username: 'kuzey_cumhuriyeti', password: PW } });
  sync();
  const p = B.openPartyBulk(bulkDeps(B));
  await wait(40);
  const box = modalBox();
  assert.equal(box.querySelector('.modal-foot .btn.primary').disabled, true, 'bos kutu');
  const ta = type(box, 'textarea', 'Batı Emirliği\n# yorum\nAda Cumhuriyeti\nkuzey_cumhuriyeti:gizli1:Kuzey Masası\nmeclis:abc:Meclis');
  assert.deepEqual(texts(box, '.pb-name'), ['Batı Emirliği', 'Ada Cumhuriyeti', 'Kuzey Masası', 'Meclis']);
  assert.deepEqual(texts(box, '.pb-status'), ['Hazır', 'Hazır', 'Satır 4: "kuzey_cumhuriyeti" zaten var', 'Satır 5: şifre en az 4 karakter olmalı']);
  assert.equal(box.querySelector('.modal-foot .btn.primary').textContent, '2 tarafı ekle');
  // v38 T2: renk sutunu yok; her satir otomatik ton alir (satirlar arasi cakismasiz, var olan taraftan farkli)
  const key = '3:Ada Cumhuriyeti';
  assert.equal(field(box, `pb.${key}.color`), null, 'satirda renk kutusu yok');
  assert.equal(box.querySelectorAll('input').filter((n) => n.getAttribute('type') === 'color').length, 0);
  assert.deepEqual(texts(box, '.pb-table th'), ['Taraf', 'Giriş', 'Ordu', 'Kullanıcı adı', 'Durum'], 'Renk basligi yok');
  const rel = box.querySelector('[data-field="pb.relation"]');
  rel.value = 'hostile';
  fire(box.querySelector('.modal-foot .btn.primary'), 'click');
  await wait(40);
  const creates = sent.filter((x) => x.kind === 'party:create');
  assert.deepEqual(creates.map((x) => [x.name, x.account.username]), [['Batı Emirliği', 'bati_emirligi'], ['Ada Cumhuriyeti', 'ada_cumhuriyeti']]);
  const used = creates.map((x) => x.color);
  assert.ok(used.every((c) => /^#[0-9a-f]{6}$/.test(c)), 'otomatik ton');
  assert.notEqual(used[0], used[1], 'satirlar arasi cakismasiz');
  assert.ok(!used.includes('#2563eb'), 'var olan tarafin rengi verilmez');
  assert.ok(creates.every((x) => /^[A-Za-z0-9_-]{8,64}$/.test(x.reqId)) && creates[0].reqId !== creates[1].reqId);
  const rels = sent.filter((x) => x.kind === 'faction:relations');
  assert.equal(rels.length, 1);
  assert.equal(rels[0].set.length, 1);
  assert.equal(rels[0].set[0].relation, 'hostile');
  assert.equal(ta.value, '# yorum\nkuzey_cumhuriyeti:gizli1:Kuzey Masası\nmeclis:abc:Meclis', 'eklenen satirlar kutudan duser');
  assert.ok(modalBox(), 'pencere acik kalir');
  assert.match(modalBox().textContent, /2 taraf eklendi/);
  type(box, 'textarea', 'meclis:abcd:Meclis');
  assert.equal(box.querySelector('.modal-foot .btn.primary').textContent, '1 tarafı ekle');
  fire(box.querySelector('.modal-foot .btn.primary'), 'click');
  const out = await p;
  assert.deepEqual(out.results.map((r) => [r.displayName, r.username, r.ok]), [['Batı Emirliği', 'bati_emirligi', true], ['Ada Cumhuriyeti', 'ada_cumhuriyeti', true], ['Meclis', 'meclis', true]]);
  assert.equal(out.results[2].password, 'abcd');
  assert.match(out.results[0].password, /^uretilen/);
  assert.equal(sent.filter((x) => x.kind === 'faction:relations').at(-1).set.length, 3, 'uc ordunun butun ciftleri');
  assert.equal(S.factions.length, 4);
});

test('toplu ekleme: Vazgec, Esc ya da × birikmis girisleri dondurur (sifre kaybolmaz); hic eklenmediyse null', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  let p = B.openPartyBulk(bulkDeps(B));
  await wait(40);
  fire(footBtn('Vazgeç'), 'click');
  assert.equal(await p, null);
  p = B.openPartyBulk(bulkDeps(B));
  await wait(40);
  type(modalBox(), 'textarea', 'Batı\nbati:1:Çift');
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  await wait(40);
  assert.ok(modalBox());
  fire(modalBox().querySelector('.modal-head button'), 'click');
  assert.match(modalBox().textContent, /Yazdıklarınız eklenmedi/, 'kalan satir varken bir kez sorar (K8)');
  fire(modalBox().querySelector('.modal-head button'), 'click');
  const out = await p;
  assert.deepEqual(out.results.map((r) => r.displayName), ['Batı']);
  assert.ok(out.results[0].password);
});

test('toplu ekleme: yanit gelmezse ayni reqId ile yeniden denenir; ikinci taraf dogmaz, sifre kaybolmaz', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const P2 = bulkDeps(B, { timeoutMs: 20 });
  const p = B.openPartyBulk({ ...P2, send: (rows, o) => B.sendBulk(rows, { ...o, timeoutMs: 20 }) });
  await wait(40);
  type(modalBox(), 'textarea', 'Batı Emirliği');
  failNext = () => 'late'; // sunucu uygular, yama gelir, yanit gelmez
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  await wait(80);
  assert.equal(S.factions.length, 1, 'sunucu ekledi');
  assert.match(modalBox().textContent, /Sonuç bilinmiyor/);
  assert.equal(modalBox().querySelector('.modal-foot .btn.primary').disabled, false, 'kendi eklenmis adi "zaten var" saymaz');
  failNext = null;
  const first = sent[0];
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  const out = await p;
  assert.equal(sent[1].reqId, first.reqId);
  assert.equal(sent[1].account.password, first.account.password);
  assert.equal(S.factions.length, 1);
  assert.equal(out.results[0].ok, true);
  assert.equal(out.results[0].password, first.account.password);
});

test('toplu ekleme: sunucu reddi satirda yazar, baglanti kopunca gerisi gonderilmez', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const p = B.openPartyBulk(bulkDeps(B));
  await wait(40);
  type(modalBox(), 'textarea', 'Bir\nİki\nÜç');
  failNext = (kind, y) => (y.name === 'İki' ? { error: 'Bu kullanıcı adı zaten var', errorEn: 'This username already exists' } : null);
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  await wait(40);
  assert.deepEqual(texts(modalBox(), '.pb-name'), ['İki']);
  assert.match(texts(modalBox(), '.pb-status')[0], /zaten var/);
  failNext = null;
  store.setConnected(false);
  disconnectSocket();
  const n = sent.length;
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  await wait(40);
  assert.equal(sent.length, n);
  assert.match(modalBox().textContent, /Bağlantı yok/);
  fire(modalBox().querySelector('.modal-head button'), 'click');
  fire(modalBox().querySelector('.modal-head button'), 'click');
  assert.equal((await p).results.length, 2);
  // kopunca gerisi gonderilmez, baglanti arada gelse de (masa sonucu gorup kendisi basar)
  disconnectSocket();
  const row = (name) => ({ key: name, name, username: name, password: 'abcd', color: '#2563eb', groups: [], signIn: true, army: true });
  const half = B.sendBulk([row('dort'), row('bes')], { reqIdOf: () => 'istek-0001' });
  connectSocket('jeton');
  const out = await half;
  assert.deepEqual(out.results.map((r) => [r.ok, r.sent]), [[false, false], [false, false]]);
  assert.equal(sent.length, n);
});

test('toplu ekleme: gozlemci rolunde ordu kendiliginden kapanir; kabine yoksa acilir; tavan yuku dogru', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const p = B.openPartyBulk(bulkDeps(B));
  await wait(40);
  const box = modalBox();
  type(box, 'textarea', 'basin:gizli1:Basın:Basın Masası');
  const role = field(box, 'pb.role');
  role.value = 'observer';
  fire(role, 'change');
  assert.equal(field(box, 'pb.1:basin:gizli1:Basın:Basın Masası.army').checked, false);
  fire(box.querySelector('.modal-foot .btn.primary'), 'click');
  await p;
  const c = sent.find((x) => x.kind === 'party:create');
  assert.equal(c.faction, null);
  assert.equal(c.account.role, 'observer');
  assert.equal(sent[0].kind, 'group:create');
  assert.deepEqual(c.account.groupIds, [S.groups[0].id]);
  assert.equal(S.groups[0].name, 'Basın Masası');
});

test('sablondan gelen komite: girissiz ordulara toplu giris; ad ve renk degismez, hicbir ikon acilmaz', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const a = party('Kuzey', { account: null });
  const b = party('Güney', { account: null, color: '#facc15' });
  const it = act('item:create', { item: { type: 'marker', layerId: layer().id, geometry: pt(), factionId: a.faction.id } }).item;
  sync();
  let opened = 0;
  const banner = B.armySignInBanner(() => { opened++; });
  assert.match(banner.textContent, /2 tarafa giriş aç/);
  fire(field(banner, 'act.armySignIns'), 'click');
  assert.equal(opened, 1);
  const p = B.openArmyBulk(bulkDeps(B));
  await wait(40);
  const box = modalBox();
  assert.deepEqual(texts(box, '.pb-name'), ['Kuzey', 'Güney']);
  assert.equal(box.querySelector('.modal-foot .btn.primary').textContent, '2 girişi ekle');
  const user = field(box, `pb.f:${a.faction.id}.user`);
  assert.equal(user.value, 'kuzey');
  user.value = 'kuzey_baskan';
  fire(user, 'change');
  const sw = field(box, `pb.f:${b.faction.id}.signIn`);
  sw.checked = false;
  fire(sw, 'change');
  assert.equal(box.querySelector('.modal-foot .btn.primary').textContent, '1 girişi ekle');
  fire(box.querySelector('.modal-foot .btn.primary'), 'click');
  const out = await p;
  assert.deepEqual(sent.map((x) => [x.kind, x.faction, x.account.username]), [['party:create', { id: a.faction.id }, 'kuzey_baskan']]);
  assert.equal(out.results.length, 1);
  assert.equal(S.factions[0].name, 'Kuzey');
  assert.equal(S.items.find((x) => x.id === it.id).visibility.mode, 'inherit');
  assert.equal(B.armySignInBanner(() => {}), null, 'girisi olan komitede serit yok');
});

test('toplu ekleme ve gozuyle bak: pencere acilmaz; gozlemci ve delege icin sunucu reddeder', async () => {
  const B = await import('../../public/js/panels/party-bulk.js');
  const M = await import('../../public/js/panels/party-match.js');
  const a = party('Kuzey');
  sync();
  store.setViewAs(a.profile.id);
  assert.equal(await B.openPartyBulk(bulkDeps(B)), null);
  assert.equal(await B.openArmyBulk(bulkDeps(B)), null);
  assert.equal(await M.openMatch(), false);
  assert.equal(M.matchBanner(() => {}), null);
  assert.equal(modalRoot.children.length, 0);
  store.setViewAs(null);
  assert.throws(() => act('party:link', { links: [] }, S.profiles.find((x) => x.id === a.profile.id)));
});

// ================================================================ eslestirme, ayirma

test('eslestirme onerisi: yalniz ayri duran giris ve ordu varsa; "Simdi degil" komite basina saklanir; bag kopunca geri gelir', async () => {
  const M = await import('../../public/js/panels/party-match.js');
  const a = party('Kuzey', { faction: null, account: { username: 'kuzey', password: PW } });
  sync();
  assert.equal(M.matchBanner(() => {}), null, 'ordu yok');
  act('party:create', { name: 'Kuzey Ordusu', color: '#14b8a6', account: null, faction: {} });
  sync();
  let opened = 0;
  let b = M.matchBanner(() => { opened++; });
  // SPEC-v36 6.6: tek cumle sonucu anlatir; onay notu Eslestir dugmesinin ipucunda
  assert.match(b.textContent, /^1 taraf iki ayrı kartta görünüyor: eşleştirin, girişi ve ordusu tek kartta toplansın\./);
  assert.match(field(b, 'act.match').title, /siz onaylamadan hiçbir şey değişmez/);
  fire(field(b, 'act.match'), 'click');
  assert.equal(opened, 1);
  dom.body.append(b);
  fire(field(b, 'act.matchLater'), 'click');
  assert.equal(b.parentNode, null);
  assert.equal(M.matchBanner(() => {}), null);
  assert.deepEqual(sent, [], 'acilista ve oneride hicbir sey yazilmaz');
  // baska komitede saklanmaz
  const keep = store.raw.session.id;
  store.raw.session.id = 'baska';
  assert.ok(M.matchBanner(() => {}));
  store.raw.session.id = keep;
  // kayit noktasina donus: n giris ayrildi
  assert.equal(M.restoredText({}), '');
  assert.equal(M.restoredText({ unlinked: 2 }), ' 2 giriş tarafından ayrıldı.');
  assert.ok(M.matchBanner(() => {}), 'ayrilan giris varsa oneri yeniden cikar');
  assert.equal(a.profile.username, 'kuzey');
});

test('eslestirme: bagli ordularla ilgisi olmayan basin girisi icin serit cikmaz, menuden acilir', async () => {
  const M = await import('../../public/js/panels/party-match.js');
  party('Kuzey');
  party('Basın Ajansı', { faction: null });
  sync();
  assert.equal(M.matchBanner(() => {}), null);
  assert.equal(M.canMatch(), true);
});

test('eslestir: oneri secili gelir, bir giris iki orduya secilemez, tek party:link, hicbir ikon acilmaz', async () => {
  const M = await import('../../public/js/panels/party-match.js');
  const k = party('Kuzey', { faction: null, color: '#16a34a', account: { username: 'kuzey', password: PW } });
  const g = party('Güney Komitesi', { faction: null, color: '#4338ca', account: { username: 'guney_komite', password: PW } });
  const ko = party('Kuzey Ordusu', { account: null, color: '#2563eb' });
  const go = party('Güney Ordusu', { account: null, color: '#b45309' });
  const it = act('item:create', { item: { type: 'marker', layerId: layer().id, geometry: pt(), factionId: ko.faction.id, icon: { color: '#2563eb' } } }).item;
  sync();
  const p = M.openMatch();
  await wait(40);
  const box = modalBox();
  assert.match(box.textContent, /Yalnız bağ kurulur; kimseye yeni bir şey açılmaz/);
  const s1 = field(box, `match.${ko.faction.id}`);
  const s2 = field(box, `match.${go.faction.id}`);
  assert.deepEqual([s1.value, s2.value], [k.profile.id, g.profile.id]);
  assert.deepEqual(texts(box, '.pm-why'), ['ad benziyor', 'ad benziyor']);
  s2.value = k.profile.id;
  fire(s2, 'change');
  assert.equal(s1.value, '', 'ayni giris oteki satirdan kalkar');
  s1.value = k.profile.id;
  fire(s1, 'change');
  s2.value = g.profile.id;
  fire(s2, 'change');
  fire(footBtn('Eşleştir'), 'click');
  assert.equal(await p, true);
  assert.deepEqual(sent, [{ kind: 'party:link', links: [
    { factionId: ko.faction.id, profileIds: [k.profile.id], take: 'faction' }, { factionId: go.faction.id, profileIds: [g.profile.id], take: 'faction' },
  ] }]);
  assert.equal(P.partyCards(store.raw).length, 2);
  assert.equal(S.factions[0].name, 'Kuzey Ordusu');
  assert.equal(S.items.find((x) => x.id === it.id).visibility.mode, 'inherit');
  assert.equal(filterStateFor(buildFullState(S), S.profiles.find((x) => x.id === k.profile.id)).items.length, 0);
});

test('eslestir: "Girisinki alinsin" yalniz tek girisli satirda; cok girisli orduda ordununki kalir', async () => {
  const M = await import('../../public/js/panels/party-match.js');
  assert.deepEqual(M.linksFrom([{ factionId: 'f1', accounts: 0 }, { factionId: 'f2', accounts: 1 }, { factionId: 'f3', accounts: 0 }], { f1: 'p1', f2: 'p2', f3: '' }, 'profile'), [
    { factionId: 'f1', profileIds: ['p1'], take: 'profile' }, { factionId: 'f2', profileIds: ['p2'], take: 'faction' },
  ]);
  const k = party('Kuzey', { faction: null, color: '#16a34a' });
  party('Kuzey Ordusu', { account: null, color: '#2563eb' });
  sync();
  const p = M.openMatch();
  await wait(40);
  const take = field(modalBox(), 'match.take.profile');
  take.checked = true;
  fire(footBtn('Eşleştir'), 'click');
  await p;
  assert.equal(sent[0].links[0].take, 'profile');
  assert.deepEqual([S.factions[0].name, S.factions[0].color], ['Kuzey', '#16a34a']);
  assert.equal(k.profile.id, S.factions[0].parties.profiles[0]);
});

test('Ayir: yalniz bag kalkar, acik kalan istihbarat sayisi yazar, ilk odak Vazgec; delege gordugunu gormeye devam eder', async () => {
  const D = await import('../../public/js/panels/party-delete.js');
  const k = party('Kuzey', { group: { name: 'Kabine A' } });
  const iki = party('', { name: '', faction: { id: k.faction.id }, account: { username: 'kuzey_iki', password: PW } });
  act('faction:update', { id: k.faction.id, patch: { parties: { profiles: [k.profile.id, iki.profile.id], groups: [k.group.id] } } });
  const g = party('Güney');
  const l = layer();
  for (let i = 0; i < 2; i++) {
    const it = act('item:create', { item: { type: 'marker', layerId: l.id, geometry: pt(), factionId: g.faction.id } }).item;
    act('intel:reveal', { itemId: it.id, factionId: k.faction.id });
  }
  sync();
  const p = D.openUnlinkSignIn(k.faction.id, cardOf(k.faction.id).accounts.find((a) => a.id === k.profile.id));
  await wait(40);
  assert.match(modalBox().textContent, /İstihbaratla açılmış 2 ikon bu girişe açık kalır/);
  assert.equal(document.activeElement.textContent, 'Vazgeç');
  fire(footBtn('Ayır'), 'click');
  await p;
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0].patch, { links: { remove: { profiles: [k.profile.id] } } });
  assert.deepEqual(S.factions.find((f) => f.id === k.faction.id).parties, { profiles: [iki.profile.id], groups: [k.group.id] });
  const seen = filterStateFor(buildFullState(S), S.profiles.find((x) => x.id === k.profile.id));
  assert.equal(seen.items.length, 2, 'daha once acilmis istihbarat kapanmaz');
});

// ================================================================ Birlik koy

const PL = async () => {
  const M = await import('../../public/js/panels/party-place.js');
  M.bindPlacing({ requestTool: (k) => { store.setTool(k); return true; } });
  return M;
};
const cardOf = (id) => P.partyCards(store.raw).find((c) => c.id === id);

test('Birlik koy: ikon tarafin renginde, factionId ile ve yalniz o tarafa acik dogar; baska taraf hicbir sey almaz', async () => {
  const M = await PL();
  const k = party('Kuzey', { color: '#14b8a6' });
  const iki = party('', { name: '', faction: { id: k.faction.id }, account: { username: 'kuzey_iki', password: PW } });
  const g = party('Güney');
  const l = layer('public'); // katman herkese acik olsa da ikon yalniz tarafa
  sync();
  const btn = M.placeUnitButton(cardOf(k.faction.id));
  assert.equal(btn.dataset.field, `act.placeUnit.${k.faction.id}`);
  assert.equal(M.placeUnitButton(cardOf(g.faction.id)).textContent.trim(), 'Birlik koy');
  fire(btn, 'click');
  assert.equal(store.tool, 'marker');
  const chip = mapWrap.querySelector('.zm-place-chip');
  assert.match(chip.textContent, /Kuzey için birlik/);
  assert.equal(chip.getAttribute('role'), 'status');
  assert.equal(chip.querySelector('select').value, 'party');
  assert.deepEqual(chip.querySelector('select').childNodes.map((o) => o.textContent), ['Yalnız bu taraf görür', 'Katman gibi']);
  const spec = { key: 'zm:armor', color: '#ff0000', color2: '#ffffff', pattern: 'split', fg: '#000000', paletteId: 'c_x', shape: 'circle', size: 'l' };
  const out = M.placingItem(spec);
  assert.deepEqual(out, {
    icon: { key: 'zm:armor', color: '#14b8a6', color2: '', pattern: 'solid', fg: '', paletteId: '', shape: 'circle', size: 'l' },
    factionId: k.faction.id,
    visibility: { mode: 'custom', allowedProfiles: [k.profile.id, iki.profile.id], allowedGroups: [] },
  });
  const it = act('item:create', { item: { type: 'marker', layerId: l.id, title: 'Gizli Tugay', geometry: pt(), status: 'active', ...out } }).item;
  const st = buildFullState(S);
  const view = (id) => filterStateFor(st, S.profiles.find((x) => x.id === id));
  assert.equal(it.factionId, k.faction.id);
  assert.equal(it.icon.color, '#14b8a6');
  for (const id of [k.profile.id, iki.profile.id]) {
    const seen = view(id).items;
    assert.deepEqual(seen.map((x) => x.title), ['Gizli Tugay']);
    assert.equal(JSON.stringify(seen).includes(k.faction.id), false, 'delegeye factionId gitmez');
  }
  assert.equal(JSON.stringify(view(g.profile.id)).includes('Gizli Tugay'), false);
  // masa degistirebilir: katman gibi
  const sel = chip.querySelector('select');
  sel.value = 'layer';
  fire(sel, 'change');
  assert.equal('visibility' in M.placingItem(spec), false);
  // arac birakilinca baglam biter
  store.setTool('select');
  assert.equal(mapWrap.querySelector('.zm-place-chip'), null);
  assert.deepEqual(M.placingItem(spec), { icon: spec }, 'olagan isaret degismez');
});

test('Birlik koy: × cikar; gozuyle bakis, ordunun silinmesi ve Vazgec baglami bitirir; renk o anki renktir', async () => {
  const M = await PL();
  const k = party('Kuzey', { color: '#14b8a6' });
  sync();
  assert.equal(M.startPlacing(cardOf(k.faction.id)), true);
  fire(mapWrap.querySelector('.zm-place-chip button'), 'click');
  assert.equal(store.tool, 'select');
  assert.equal(M.isPlacing(), false);
  M.startPlacing(cardOf(k.faction.id));
  act('party:update', { factionId: k.faction.id, patch: { color: '#facc15' } });
  sync();
  assert.equal(M.placingItem({ key: 'a' }).icon.color, '#facc15');
  act('faction:delete', { id: k.faction.id });
  sync();
  assert.equal(M.isPlacing(), false, 'ordu silindi');
  assert.equal(mapWrap.querySelector('.zm-place-chip'), null);
  const g = party('Güney');
  sync();
  M.startPlacing(cardOf(g.faction.id));
  store.setViewAs(g.profile.id);
  assert.equal(M.isPlacing(), false);
  assert.equal(M.startPlacing(cardOf(g.faction.id)), false, 'gozuyle bakarken calismaz');
  store.setViewAs(null);
  assert.equal(M.startPlacing({ army: false }), false);
  assert.equal(M.placeUnitButton({ army: false }), null);
});

test('Birlik koy gorunurlugu: girissiz tarafta katman, yalniz kabineyle baglida kabine, ortak girisli tarafta o giris', async () => {
  const M = await PL();
  const bare = party('Milis', { account: null });
  const g = party('Güney', { group: { name: 'Kabine A' } });
  const ada = party('Ada', { account: null });
  act('faction:update', { id: ada.faction.id, patch: { parties: { profiles: [], groups: [g.group.id] } } });
  const dogu = party('Doğu', { account: null });
  act('party:link', { links: [{ factionId: dogu.faction.id, profileIds: [g.profile.id] }] });
  sync();
  assert.equal(M.placementVisibility(cardOf(bare.faction.id)), null);
  assert.deepEqual(M.placementVisibility(cardOf(ada.faction.id)), { mode: 'custom', allowedProfiles: [], allowedGroups: [g.group.id] });
  assert.deepEqual(M.placementVisibility(cardOf(dogu.faction.id)), { mode: 'custom', allowedProfiles: [g.profile.id], allowedGroups: [] });
  // kabine bagi olan ama kendi girisi de olan tarafta kabine acilmaz (daha dar olan)
  act('faction:update', { id: g.faction.id, patch: { parties: { profiles: [g.profile.id], groups: [g.group.id] } } });
  sync();
  assert.deepEqual(M.placementVisibility(cardOf(g.faction.id)).allowedGroups, []);
  M.startPlacing(cardOf(bare.faction.id));
  const chip = mapWrap.querySelector('.zm-place-chip');
  assert.equal(chip.querySelector('select'), null, 'girissiz tarafta secim yok');
  assert.match(chip.textContent, /katman gibi/i);
  store.setTool('select');
});

test('Birlik koy: son ikon kaydi tarafin rengini saklamaz; draw.js tek noktadan gecer', async () => {
  const M = await PL();
  const prev = { key: 'zm:tank', color: '#111111', color2: '#222222', pattern: 'split', fg: '', paletteId: 'c1', shape: 'circle' };
  const picked = { key: 'zm:ship', color: '#14b8a6', color2: '', pattern: 'solid', fg: '', paletteId: '', shape: 'square' };
  assert.deepEqual(M.lastIconAfter(prev, picked), picked, 'baglam yoksa aynen');
  const k = party('Kuzey');
  sync();
  M.startPlacing(cardOf(k.faction.id));
  assert.deepEqual(M.lastIconAfter(prev, picked), { key: 'zm:ship', color: '#111111', color2: '#222222', pattern: 'split', fg: '', paletteId: 'c1', shape: 'square' });
  store.setTool('select');
  const src = read('public/js/draw.js');
  assert.ok(src.includes('let spec = placingSpec(prev);'));
  assert.ok(src.includes('if (!(quick && prev)) {'));
  assert.ok(src.includes('const party = placingItem(spec);'));
  assert.ok(src.includes('saveLastIcon(lastIconAfter(prev, spec));'));
  assert.ok(src.includes('bindPlacing({ requestTool });'));
});

test('Birlik koy: ikon secici tarafin renginde ve piyadeyle acilir; secicide bilerek degisen renk kalir, ordu bagi ve gorunurluk degismez', async () => {
  const M = await PL();
  const prev = { key: 'zm:tank', color: '#111111', color2: '#222222', pattern: 'split', fg: '#ffffff', paletteId: 'c1', border: '#333333', shape: 'square' };
  // SPEC-v37 2.2-2.4: baglam yokken de taraf sorulur; son taraf yoksa ikon tarafsiz (notr gri) acilir, renk alanlari bosalir
  assert.deepEqual(M.placingSpec(prev), { ...prev, paletteId: '', color: '#64748b', color2: '', pattern: 'solid', fg: '', border: '' }, 'baglam yoksa tarafsiz');
  assert.equal(M.placingSpec(null), null);
  const k = party('Kuzey', { color: '#14b8a6' });
  sync();
  M.startPlacing(cardOf(k.faction.id));
  const seed = { color: '#14b8a6', color2: '', pattern: 'solid', fg: '', paletteId: '' };
  assert.deepEqual(M.placingSpec(null), { key: 'zm:infantry', ...seed });
  const open = M.placingSpec(prev);
  assert.deepEqual(open, { key: 'zm:tank', border: '', shape: 'square', ...seed });
  // renk secicide degismedi: karttaki o anki renk yazilir (secici acikken renk degismis olabilir)
  act('party:update', { factionId: k.faction.id, patch: { color: '#facc15' } });
  sync();
  assert.equal(M.placingItem({ ...open, key: 'zm:ship' }).icon.color, '#facc15');
  // renk secicide bilerek degisti: secilen renk kalir
  const own = M.placingItem({ ...open, color: '#7c2d12', pattern: 'split', color2: '#111111' });
  assert.deepEqual([own.icon.color, own.icon.pattern, own.icon.color2, own.factionId], ['#7c2d12', 'split', '#111111', k.faction.id]);
  assert.deepEqual(own.visibility.allowedProfiles, [k.profile.id]);
  store.setTool('select');
});

// ================================================================ sekmeye baglanma

test('Taraflar sekmesi: seritler basta, ⋯ menusunde uc satir (yazanlar cevrimdisi pasif), ayrintida Birlik koy, gozuyle bakta bos', async () => {
  const pane = new FakeEl('div');
  pane.id = 'panel-profiles';
  dom.body.append(pane);
  const PR = await import('../../public/js/panels/profiles.js');
  const k = party('Kuzey');
  party('Milis', { account: null });
  party('Basın', { faction: null });
  sync();
  PR.init();
  await wait(30);
  assert.ok(field(pane, 'act.match'), 'eslestirme onerisi');
  assert.equal(field(pane, 'act.armySignIns'), null, 'girisi olan komitede toplu giris seridi yok');
  fire(pane.querySelector('.zm-pane-head .more-btn'), 'click');
  const menu = () => document.querySelectorAll('.menu-pop').at(-1);
  assert.deepEqual(texts(menu(), '.menu-label'), ['Toplu taraf ekle…', '1 tarafa giriş aç…', 'Orduları ve girişleri eşleştir…', 'Giriş bilgileri…', 'Kabineler', 'Kriz Masası hesabı ekle…']);
  const item = [...menu().querySelectorAll('[role=menuitem]')].find((n) => n.textContent.includes('Toplu'));
  fire(item, 'click');
  await wait(40);
  assert.match(modalBox().textContent, /Toplu taraf ekle/);
  type(modalBox(), 'textarea', 'Batı');
  fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click');
  await wait(60);
  const made = S.profiles.find((p) => p.username === 'bati');
  assert.ok(made, 'pencere sekmeden gonderir');
  assert.match(modalBox().textContent, /Batı/, 'sonuc tablosu sifreyle');
  assert.match(texts(modalBox(), 'td.mono')[0], /^[A-Za-z0-9]{10}$/);
  modalRoot.replaceChildren();
  // kart menusu: lejant satiri sekmenin kendi satirlari arasinda; ordusuz kartta yok
  const labels = (id) => { fire(field(pane, `more.${id}`), 'click'); return texts(menu(), '.menu-label'); };
  assert.deepEqual(labels(k.faction.id), ['Adı değiştir…', 'Rengi değiştir', 'Giriş ekle…', 'Lejantta göster', 'Bu tarafın bütün birliklerini seç', 'Tarafı sil…']);
  assert.deepEqual(labels(S.profiles.find((p) => p.displayName === 'Basın').id), ['Adı değiştir…', 'Rengi değiştir', 'Tarafı sil…']);
  fire(field(pane, `card.${k.faction.id}`), 'click');
  await wait(30);
  assert.ok(field(pane, `act.placeUnit.${k.faction.id}`));
  store.setConnected(false);
  assert.equal(field(pane, `act.placeUnit.${k.faction.id}`).disabled, true, 'baglanti yokken pasif');
  assert.equal(field(pane, 'act.match').disabled, true);
  store.setConnected(true);
  store.setViewAs(k.profile.id);
  await wait(30);
  assert.equal(pane.childNodes.length, 0);
  store.setViewAs(null);
  pane.remove();
});

test('sablon penceresi toplu girisi soyler; geri yukleme bildirimi ayrilan girisleri yazar; stil sayfasi bagli', () => {
  const tpl = read('public/js/io/template.js');
  assert.ok(tpl.includes('Komite açılınca Taraflar sekmesinin başındaki düğmeyle {n} tarafa tek pencereden giriş açabilirsiniz.'));
  const log = read('public/js/panels/log.js');
  assert.equal((log.match(/\+ restoredText\(r\) \+ droppedText\(r\), 'ok'\)/g) || []).length, 2, 'kayit noktasi ve yedek');
  // stil sayfasi party.css'ten hemen sonra; baski kurallari (print.css) en sonda. Aradaki sonraki stil dosyalari (v35 gov.css)
  // bu sirayi bozmaz (sira dizisiyle denetlenir, art arda gelis degil)
  const html = read('public/index.html');
  assert.match(html, /party\.css">\n {2}<link rel="stylesheet" href="\/css\/party-tools\.css">/);
  const sheets = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);
  assert.ok(sheets.indexOf('/css/party-tools.css') > 0 && sheets.indexOf('/css/party-tools.css') < sheets.indexOf('/css/print.css'), 'party-tools.css print.css\'ten once');
  assert.equal(sheets.at(-1), '/css/print.css', 'print.css son stil sayfasi');
  // yazi boyutu: sabit px yazi yok (olcek carpani), birlik renk kodu yok
  const css = read('public/css/party-tools.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b/, 'renk yalniz belirtecten');
  for (const m of css.matchAll(/font(?:-size)?:[^;}]*px[^;}]*/g)) assert.ok(m[0].includes('--ui-scale') || m[0] === 'font-size: 16px', m[0]);
  for (const rel of ['party-visibility', 'party-relation', 'party-bulk', 'party-match', 'party-place', 'party-legend', 'party-tools']) {
    const src = read(`public/js/panels/${rel}.js`);
    assert.doesNotMatch(src, /[—‘’“”]/, `${rel}: em dash ya da kivrik tirnak`);
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi/);
  }
});

test('gizlilik: eslestirme, toplu ekleme, Birlik koy ve lejant sonrasi delegeye ordu, iliski, baska giris ve etiket bagi gitmez', async () => {
  const M = await PL();
  const a = party('Kuzey', { color: '#14b8a6' });
  const b = party('Gizli Darbe', { color: '#facc15' });
  act('faction:relations', { set: P.allPairs([a.faction.id, b.faction.id], 'hostile') });
  act('party:legend', { factionId: a.faction.id, on: true });
  const l = layer('public');
  sync();
  M.startPlacing(cardOf(b.faction.id));
  act('item:create', { item: { type: 'marker', layerId: l.id, title: 'Darbe Tugayı', geometry: pt(), ...M.placingItem({ key: 'zm:armor' }) } });
  store.setTool('select');
  const st = buildFullState(S);
  const v = filterStateFor(st, S.profiles.find((x) => x.id === a.profile.id));
  const text = JSON.stringify(v);
  for (const s of ['Gizli Darbe', 'Darbe Tugayı', b.faction.id, b.profile.id, 'hostile', 'tagId', '"factions"', '"relations"']) assert.ok(!text.includes(s), s);
  assert.deepEqual(v.palette.map((c) => c.name), ['Kuzey'], 'yalniz bilerek acilan taraf');
});
