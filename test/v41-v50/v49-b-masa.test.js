// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v49 kol B, masanin ekrani: ilde gercek tutan (P-1), "Kimler
// görebilir?" satiri ve toplu "Kendi tarafı görsün" (P-3), birlik onerisi (P-9), "Düşman yap" (P-10), katalogda ulke adi (P-12), catisma
// penceresinin guc cubugu (S-10) ve hedefin hava savunmasi (S-11). Gercek moduller, sahte DOM ve soket; sunucu kurali gercek applyOp.
import { createRequire } from 'node:module';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, map, mapWrap, modalBox, modalRoot, net, store, ui, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { scene, PUB } from '../yardimcilar/v46-toprak-ortak.js';

const file = (name) => JSON.parse(fs.readFileSync(new URL(`../public/data/${name}`, import.meta.url), 'utf8'));
const KAT = file('katalog.json');
let heldNow = [];
globalThis.turf = createRequire(import.meta.url)('@turf/turf');
globalThis.fetch = async (url) => {
  const il = /admin1\/[A-Z]{3}\.json/.exec(String(url));
  const body = il ? file(il[0]) : String(url).includes('gov-held') ? { held: heldNow } : KAT;
  return { ok: true, status: 200, headers: { get: () => 'application/json' }, json: async () => body, text: async () => JSON.stringify(body) };
};

const { op } = await import('../../public/js/api.js');
const PP = await import('../../public/js/panels/party-place.js');
const DR = await import('../../public/js/draw.js');
const RD = await import('../../public/js/render.js');
const WCC = await import('../../public/js/panels/war-catalog-core.js');
const B = await import('../../public/js/battle.js');
const HELD = await import('../../public/js/held-watch.js');
const HUI = await import('../../public/js/held-ui.js');
const NEWS = await import('../../public/js/land-news.js');
const GN = await import('../../public/js/gov-names.js');
const CC = await import('../../public/js/countries-core.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { heldList } = await import('../../server/land-occupied.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { revealPlan } = await import('../../shared/command.js');
const { simulateBattle } = await import('../../shared/combat.js');
const { combatValue } = await import('../../shared/units.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH, simulate: simulateBattle, terrain: {} }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
net.answer = (kind, data) => {
  try { const out = act(kind, data); sync(); return out; } catch (e) { return { error: e.message }; }
};
const fragAppend = FakeEl.prototype.append;
FakeEl.prototype.append = function append(...nodes) { return fragAppend.apply(this, nodes.flatMap((n) => (n && n.isFrag ? [...n.childNodes] : [n]))); };
FakeEl.prototype.click = function click() { fire(this, 'click'); };
document.createDocumentFragment = () => { const f = new FakeEl('div'); f.isFrag = true; return f; };
map.invalidateSize = () => {};
const C = { ...ctx(), op };
RD.initRender(C);
DR.initDraw(C);
try { CC.initCountries({ ...ctx(), ui, map }); } catch { /* L.canvas sahnede yok */ }

let A = '';
let G = '';
beforeEach(async () => {
  modalRoot.replaceChildren();
  mapWrap.replaceChildren();
  dom.toasts.replaceChildren();
  localStorage.clear();
  localStorage.setItem('nomos.lang', 'tr');
  store.reset();
  heldNow = [];
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('layer:create', { layer: { name: 'Masa katmanı' } });
  const party = (name, color) => act('party:create', { name, color, account: { username: `u${color.slice(1, 5)}`, password: 'Cok-Gizli-Sifre-9173' }, faction: {} }).faction.id;
  A = party('Rusya', '#dc2626');
  G = party('Ukrayna', '#eab308');
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  await wait(2);
});

const field = (root, name) => root.querySelector(`[data-field="${name}"]`);
const force = () => modalBox().querySelector('.zm-pick-force');
const chips = () => force().querySelectorAll('.zm-force-chip').map((b) => String(b.dataset.field)).filter((x) => x.startsWith('unit.') && !x.startsWith('unit.count'));
const picked = () => force().querySelectorAll('.zm-force-chip').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.field)[0];
const pickIcon = (key) => fire(modalBox().querySelectorAll('.zm-pick-cell').find((b) => b.dataset.key === key), 'click');
const pickParty = (fid) => fire(modalBox().querySelector(`.zm-party-chip[data-party="${fid}"]`), 'click');
const ok = async () => { fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click'); await wait(20); };
const open = async (lng = 35) => { DR.placeMarkerAt({ lng, lat: 48 }); await wait(10); };
const last = () => S.items.at(-1);
const recOf = (id) => KAT.records.find((r) => r.id === id);
const unit = (title, f, lng, rows, extra = {}) => act('item:create', { item: {
  type: 'marker', layerId: S.layers[0].id, geometry: { type: 'Point', coordinates: [lng, 48] }, title, factionId: f, forces: rows.map(([typeId, count]) => ({ typeId, count })), ...extra,
} }).item.id;
const delegate = (f) => { const id = S.factions.find((x) => x.id === f).parties.profiles[0]; return S.profiles.find((p) => p.id === id); };
const sees = (p, id) => filterStateFor(buildFullState(S), p).items.some((i) => i.id === id);

// ---------------------------------------------------------------- P-1

const HATAY = 'TUR-2289';
test('P-1: iki taraf birbirini gormezken zayif olan ili tutuyor sayilmaz; satir "doubt" tasir, delegeye giden kopya ayni kalir', () => {
  const c = scene({ countries: ['TUR', 'SYR'], fill: true });
  const type = c.act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).data.unitType.id;
  const party = (name, country) => { const id = c.act('faction:create', { faction: { name } }).data.faction.id; c.act('faction:update', { id, patch: { country } }); return id; };
  const [T, Y] = [party('Kuzey', 'TUR'), party('Güney', 'SYR')];
  c.act('faction:relations', { set: [{ a: T, b: Y, relation: 'hostile' }] });
  const tur = makeProfile({ username: 'turkiye', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  c.s.profiles.push(tur);
  c.act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [tur.id] } } });
  const put = (f, count, visibility) => c.act('item:create', { item: { type: 'marker', layerId: c.layer, title: `B${count}`, geometry: { type: 'Point', coordinates: [36.17, 36.2] }, factionId: f, forces: [{ typeId: type, count }], visibility } }).data.item.id;
  const only = (p) => ({ mode: 'custom', allowedProfiles: [p.id], allowedGroups: [] });
  const strong = put(T, 9000, only(tur));
  const weak = put(Y, 4000, only(c.syr));
  const [row] = heldList(c.s);
  assert.deepEqual([row.code, row.lost, row.gain, row.holder], [HATAY, false, ['SYR'], 'SYR']);
  assert.deepEqual(row.doubt, [{ id: 'SYR', units: [strong] }]);
  const seen = (p) => JSON.stringify(filterStateFor(buildFullState(c.s), p));
  for (const p of [tur, c.syr]) assert.doesNotMatch(seen(p), /doubt/);
  assert.deepEqual(filterStateFor(buildFullState(c.s), c.syr).govs.SYR.held.held, [HATAY], 'delegasyonun okudugu degismedi');
  // gercekten guclenince isgal: isaret kalkar
  c.act('item:update', { id: weak, patch: { forces: [{ typeId: type, count: 20000 }] } });
  assert.equal(heldList(c.s)[0].doubt, undefined);
  // sahibi kendi birligini gormuyorsa ilini elinden cikmis sanir
  c.act('item:update', { id: weak, patch: { visibility: PUB, forces: [{ typeId: type, count: 4000 }] } });
  c.act('item:update', { id: strong, patch: { visibility: { mode: 'admin' } } });
  const [gone] = heldList(c.s);
  assert.equal(gone.lost, true);
  assert.deepEqual(gone.doubt, [{ id: 'SYR', units: [strong] }, { id: 'TUR', units: [strong] }]);
});

test('P-1: masa "İl işgal altında değil" okur; İli aktar, tarama ve isgal haberi yalniz gercek tutanda', async () => {
  const t1 = act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).unitType.id;
  const u = unit('Ukrayna Tank 1', G, 36, [[t1, 60]]);
  act('faction:relation', { a: A, b: G, relation: 'hostile' });
  const card = (id) => ({ id, currency: 'TRY', econ: { gdp: 1200 }, baseIncome: 1e9, model: { v: 1, on: true, price: 1, anc: { up: 1, army: 0, gdp: 1200 } } });
  const list = async (rows) => { heldNow = rows; sync(); store.raw.govs = { TUR: card('TUR'), SYR: card('SYR') }; dom.toasts.replaceChildren(); await HELD.flushHeld(); await wait(60); return dom.toasts.querySelectorAll('.toast-text').map((n) => n.textContent).join('|'); };
  const row = { code: HATAY, owner: 'TUR', holder: 'SYR', party: A, units: [], share: 0.02, usd: 1, lost: false, gain: ['SYR'], doubt: [{ id: 'SYR', units: [u] }] };
  await list([]);
  const news = await list([row]);
  assert.match(news, /Hatay: \S+ kendini burada daha güçlü sanıyor\. Görmediği: Ukrayna Tank 1$/);
  assert.doesNotMatch(news, /işgal altında/);
  const box = HUI.provinceHeldBox(HATAY, { give: () => assert.fail('aktarma onerilmez') });
  assert.match(box.textContent, /^İl işgal altında değil/);
  assert.match(box.textContent, /kendini burada daha güçlü sanıyor\. Görmediği: Ukrayna Tank 1\./);
  assert.equal(box.querySelector('button'), null);
  assert.equal(HELD.heldSeen().size, 0, 'haritada tarama yok');
  const strip = (owner) => HUI.heldStrip({ owner, card: store.raw.govs[owner], desk: true, onShow: () => {} });
  assert.match(strip('SYR').textContent, /^Tutmadığı hâlde tuttuğunu sandığı iller: /);
  assert.equal(strip('TUR'), null);
  assert.equal(await list([row]), '', 'ayni hal yeniden soylenmez');
  const real = await list([{ ...row, doubt: undefined, lost: true }]);
  assert.match(real, /işgal altında, tutan/);
  assert.ok(HUI.provinceHeldBox(HATAY, { give: () => {} }).querySelector('button'), 'gercek tutanda oneri durur');
  assert.match(NEWS.landLines({ doubt: [{ code: HATAY, owner: 'TUR', id: 'TUR', units: [] }] })[0].text, /bu ili elinden çıkmış sanıyor$/);
});

// ---------------------------------------------------------------- P-3

test('P-3: hazir gorunurluk katman gibi kalir; satir durumu yazar, tek tikla yalniz bu taraf; Aynisini koy onu surdurur', async () => {
  act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } });
  sync();
  await open();
  const see = () => modalBox().querySelector('.zm-party-see');
  pickIcon('zm:armor');
  assert.equal(see().hidden, true, 'tarafsizda satir yok');
  pickParty(A);
  assert.equal(see().hidden, false);
  assert.match(see().textContent, /^Kimler görebilir\? Katman gibi: Rusya görmez/);
  await ok();
  assert.equal(last().visibility.mode, 'inherit', 'hazir kural SPEC-v37 2.4');
  assert.equal(sees(delegate(A), last().id), false);
  await open(36);
  fire(field(modalBox(), 'party.see'), 'click');
  assert.match(see().textContent, /^Kimler görebilir\? Yalnız bu taraf: Rusya/);
  pickParty(G);
  assert.match(see().textContent, /Katman gibi: Ukrayna görmez/, 'secim tarafa ozel');
  pickParty(A);
  await ok();
  assert.deepEqual([last().visibility.mode, last().visibility.allowedProfiles, last().visibility.allowedGroups], ['custom', [delegate(A).id], []]);
  assert.equal(sees(delegate(A), last().id), true);
  assert.equal(sees(delegate(G), last().id), false);
  DR.placeSameAt({ lng: 37, lat: 48 });
  await wait(20);
  assert.equal(last().visibility.mode, 'custom');
  await open(38);
  fire(field(modalBox(), 'party.see'), 'click');
  assert.match(see().textContent, /Katman gibi/);
  await ok();
  assert.equal(last().visibility.mode, 'inherit');
  // katman tarafa ya da herkese aciksa satir onu soyler
  act('layer:update', { id: S.layers[0].id, patch: { visibility: PUB } });
  sync();
  assert.match(PP.placingPicker().party.see.textContent, /Katman gibi: herkes/);
  act('layer:update', { id: S.layers[0].id, patch: { visibility: { mode: 'custom', allowedProfiles: [delegate(A).id], allowedGroups: [] } } });
  sync();
  assert.match(PP.placingPicker().party.see.textContent, /Katman gibi: Rusya görür/);
});

test('P-3: toplu "Kendi tarafı görsün": her birlik yalniz kendi tarafina acilir, gizli guc gizli kalir, tek geri al', () => {
  const t1 = act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).unitType.id;
  const a = unit('A', A, 35, [[t1, 5]]);
  const g = unit('G', G, 36, [[t1, 5]], { forcesHidden: true });
  const pub = unit('Acik', A, 37, [[t1, 5]], { visibility: PUB });
  const loose = act('item:create', { item: { type: 'marker', layerId: S.layers[0].id, geometry: { type: 'Point', coordinates: [38, 48] }, title: 'Tarafsiz' } }).item.id;
  const ids = [a, g, pub, loose];
  const history = createHistory();
  const before = captureHistory(S, captureState(S));
  const opn = { kind: 'items:bulkUpdate', ids, reveal: { key: revealPlan(S, ids).key } };
  const res = applyOp(S, masa, opn, {});
  history.record(S, { profile: masa, tab: 'sekme_masa_00000001', op: opn, res, before, now: 1e6 });
  assert.equal(res.data.count, 2);
  const [pa, pg] = [delegate(A), delegate(G)];
  assert.deepEqual([a, g, pub, loose].map((id) => [sees(pa, id), sees(pg, id)]), [[true, false], [false, true], [true, true], [false, false]]);
  const gv = filterStateFor(buildFullState(S), pg).items.find((i) => i.id === g);
  assert.doesNotMatch(JSON.stringify(gv), /"count":5/, 'gizli guc acilmaz');
  assert.throws(() => applyOp(S, pa, opn, {}), /yalnız Kriz Masası/);
  assert.throws(() => applyOp(S, masa, { ...opn, reveal: { key: 'eski' } }, {}), /değişti/);
  const again = applyOp(S, masa, { ...opn, reveal: { key: revealPlan(S, ids).key } }, {});
  assert.deepEqual([again.readOnly, again.data.count], [true, 0]);
  const h = history.forTab(S, masa, 'sekme_masa_00000001');
  applyOp(S, masa, { kind: 'history:undo' }, { history: h });
  assert.deepEqual(ids.map((id) => sees(pa, id)), [false, false, true, false]);
  assert.equal(S.items.find((i) => i.id === a).visibility.mode, 'inherit');
});

// ---------------------------------------------------------------- P-9, P-12

test('P-9: baska tarafin turu secili gelmez, tarafin ulkesinin urettikleri onde; komitenin turu ve sifirdan kurma yolu durur', async () => {
  const names = { RUS: { nameTr: 'Rusya', name: 'Russia' }, UKR: { nameTr: 'Ukrayna', name: 'Ukraine' } };
  GN.setGovNames({ nameOf: (id) => (names[id] || {}).nameTr || id, both: (id) => names[id] && { tr: names[id].nameTr, en: names[id].name } });
  S.govs = { RUS: { currency: 'RUB' }, UKR: { currency: 'UAH' } };
  act('faction:update', { id: A, patch: { country: 'RUS' } });
  act('faction:update', { id: G, patch: { country: 'UKR' } });
  const ua = KAT.records.find((r) => r.category === 'infantry' && r.origin === 'UA');
  const tur = act('unitType:create', { unitType: WCC.unitTypeFromRecord(ua, KAT.origins) }).unitType.id;
  unit('Ukrayna Piyade 1', G, 34, [[tur, 900]]);
  sync();
  await open();
  pickIcon('zm:infantry');
  pickParty(A);
  await wait(60);
  assert.equal(picked(), 'unit.none', 'Rusya icin Ukrayna piyadesi secili gelmez');
  const list = chips();
  assert.ok(list.includes(`unit.${tur}`), 'komitenin turu listede kalir');
  const recs = list.filter((x) => x.startsWith('unit.rec:')).map((x) => recOf(x.slice(9)).origin);
  assert.ok(recs.length >= 2 && ['RU', 'SU'].includes(recs[0]) && ['RU', 'SU'].includes(recs[1]), JSON.stringify(recs));
  assert.ok(list.indexOf(`unit.${tur}`) > list.findIndex((x) => x.startsWith('unit.rec:')), 'kendi urettikleri onde');
  assert.ok(field(force(), 'unit.catalog'), '"Katalogdan seç…" durur');
  pickParty(G);
  await wait(5);
  assert.equal(picked(), `unit.${tur}`, 'Ukrayna kendi turunu secili bulur');
  // elle kurulmus, kimsenin kullanmadigi tur eskisi gibi secili gelir
  const el = act('unitType:create', { unitType: { name: 'El yapımı', category: 'infantry' } }).unitType.id;
  sync();
  pickParty(A);
  await wait(5);
  assert.equal(picked(), `unit.${el}`);
  fire(modalBox().querySelectorAll('.modal-foot button')[0], 'click');
  await wait(5);
});

test('P-9: oneri listesi ulkenin kaydi yoksa bugunku karisimdir; ulke adi iki dilde eslesir', () => {
  assert.deepEqual(WCC.offerRecords(KAT.records, 'tank', null, 6, []), WCC.offerRecords(KAT.records, 'tank'));
  const tr = WCC.offerRecords(KAT.records, 'tank', null, 6, ['TR']);
  const n = KAT.records.filter((r) => r.category === 'tank' && r.origin === 'TR' && WCC.inServiceIn(r, WCC.YEAR_MAX)).length;
  assert.ok(n > 0 && tr.slice(0, Math.min(6, n)).every((r) => r.origin === 'TR'));
  assert.deepEqual(WCC.ownOrigins({ name: 'Russia' }, KAT.origins), ['RU', 'SU']);
  assert.deepEqual(WCC.ownOrigins({ nameTr: 'TÜRKİYE' }, KAT.origins), ['TR']);
  assert.deepEqual(WCC.ownOrigins(null, KAT.origins), []);
  assert.deepEqual(WCC.ownOrigins({ name: 'Brazil' }, KAT.origins), []);
});

test('P-12: katalog aramasi ureten ulkenin Turkce ve Ingilizce adini bulur; ad ile birlikte de', () => {
  const find = (q) => WCC.filterRecords(KAT.records, { category: 'warship', q }, KAT.origins);
  const ru = KAT.records.filter((r) => r.category === 'warship' && r.origin === 'RU');
  for (const q of ['Rusya', 'rusya', 'Russia']) for (const r of ru) assert.ok(find(q).includes(r), `${q} ${r.name}`);
  assert.ok(WCC.filterRecords(KAT.records, { q: 'Ukrayna sam' }, KAT.origins).every((r) => r.origin === 'UA' || /ukrayna|ukrain/i.test(r.name + r.nameEn)));
  assert.equal(WCC.matchesQuery(ru[0], 'Rusya'), /rusya|russia/i.test(ru[0].name + ru[0].nameEn), 'tablo verilmezse eski arama');
});

// ---------------------------------------------------------------- P-10, S-10, S-11

async function war2() {
  const tank = act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).unitType.id;
  const mil = act('unitType:create', { unitType: { name: 'Milis', category: 'militia' } }).unitType.id;
  const a = unit('Rusya Tank', A, 35, [[tank, 40]]);
  const b = unit('Ukrayna Milis', G, 35.05, [[mil, 100]]);
  sync();
  await wait(2);
  return { a, b, tank, mil };
}
const selected = () => modalBox().querySelectorAll('label.bat-item').filter((n) => n.querySelector('input').checked).map((n) => n.querySelector('.bat-item-name').textContent);

test('P-10: "Düşman yap" iliskiyi tek islemle degistirir; pencere ve secim yerinde kalir; kendiliginden degismez', async () => {
  const { a, b } = await war2();
  B.openBattleDialog({ itemId: a });
  await wait(20);
  const tick = modalBox().querySelectorAll('section.bat-col')[1].querySelectorAll('label.bat-item').find((n) => n.querySelector('.bat-item-name').textContent === 'Ukrayna Milis').querySelector('input');
  tick.checked = true;
  fire(tick, 'change');
  await wait(10);
  const box = modalBox();
  assert.deepEqual(net.sent, [], 'masa basmadan hicbir sey yazilmaz');
  assert.match(box.querySelector('.bat-warn').textContent, /Rusya ile Ukrayna: Tarafsız/);
  const was = selected();
  fire(field(box, 'bat.hostile'), 'click');
  await wait(20);
  assert.deepEqual(net.sent.map((x) => [x.kind, x.set]), [['faction:relations', [{ a: A, b: G, relation: 'hostile' }]]]);
  assert.equal(modalBox(), box, 'ayni pencere');
  assert.deepEqual(selected(), was);
  assert.equal(box.querySelector('.bat-warn'), null);
  assert.equal(box.querySelector('.modal-foot .btn.primary').disabled, false);
  fire(box.querySelector('.modal-foot .btn'), 'click');
  await wait(5);
  act('faction:relation', { a: A, b: G, relation: 'neutral' });
  sync();
  // ayni dugme uzaktan vurus penceresinde
  const top = act('unitType:create', { unitType: { name: 'Obüs', category: 'artillery' } }).unitType.id;
  const gun = unit('Rusya Obüs', A, 35.1, [[top, 20]]);
  sync();
  net.sent.length = 0;
  B.openStrikeDialog({ shooterId: gun, targetId: b });
  await wait(20);
  assert.ok(field(modalBox(), 'bat.hostile'));
  fire(modalBox().querySelector('.modal-foot .btn'), 'click');
  await wait(5);
});

test('S-10: guc cubugu turun ates gucu ve dayanikliligiyla agirlanir; kart puani ayni; katalog catismalarinda kazanani daha sik gosterir', async () => {
  const { a, b, tank } = await war2();
  const raw = (id) => store.rawItem(id);
  assert.ok(B.fightValue(raw(a)) > B.fightValue(raw(b)), '40 tank 100 milisten guclu');
  assert.ok(B.forceStats(raw(a)).value < B.forceStats(raw(b)).value, 'kart puani toplami degismedi');
  assert.equal(B.forceStats(raw(a)).value, 40 * combatValue(S.unitTypes.find((u) => u.id === tank)));
  // gemideki ucaklar ve bos ikon
  assert.equal(B.fightValue({}), 0);
  const { rng } = await import('../yardimcilar/v25-gerial-gercek-ortak.js');
  const land = { infantry: [200, 3000], militia: [200, 3000], special_forces: [50, 300], atgm: [5, 60], mortar: [5, 40], tank: [5, 80], ifv: [5, 80], artillery: [4, 40] };
  let n = 0;
  let eski = 0;
  let yeni = 0;
  for (let s = 0; s < 200; s++) {
    const r = rng(s + 1);
    const types = new Map();
    const mk = (id, f, lng) => {
      const ks = Object.keys(land).filter(() => r() < 0.4);
      if (!ks.length) ks.push('infantry');
      const forces = ks.map((k) => {
        const of = KAT.records.filter((u) => u.category === k);
        const u = of[Math.floor(r() * of.length)];
        types.set(u.id, u);
        return { typeId: u.id, count: Math.round(land[k][0] + r() * (land[k][1] - land[k][0])) };
      });
      return { itemId: id, title: id, factionId: f, lat: 39, lng, lines: forces, forces };
    };
    const [x, y] = [mk('a', 'fa', 35), mk('b', 'fb', 35.01)];
    const run = simulateBattle({ sides: [{ key: 'A', posture: 'defend', units: [x] }, { key: 'B', posture: 'defend', units: [y] }], unitTypes: [...types.values()], factions: [], rounds: 10, seed: s });
    if (run.summary.winner === 'draw') continue;
    n += 1;
    store.raw.unitTypes = [...types.values()];
    const won = run.summary.winner === 'A';
    if ((B.forceStats(x).value > B.forceStats(y).value) !== won) eski += 1;
    if ((B.fightValue(x) > B.fightValue(y)) !== won) yeni += 1;
  }
  assert.ok(n > 100 && yeni < eski * 0.75, JSON.stringify({ n, eski, yeni }));
});

test('S-11: uzaktan vur penceresi hedefin kendi hava savunmasini yazar; uzaktan atista uçaksavar yok, yakindan var; EN', async () => {
  act('faction:relation', { a: A, b: G, relation: 'hostile' });
  const id = (name, category) => act('unitType:create', { unitType: { name, category } }).unitType.id;
  const us = unit('Rusya Üs', A, 35, [[id('Jet', 'fighter'), 20]]);
  const hedef = unit('Ukrayna Üs', G, 35.9, [[id('SAM', 'sam'), 2], [id('Uçaksavar', 'aa_gun'), 6]]);
  sync();
  B.openStrikeDialog({ shooterId: us, targetId: hedef });
  await wait(20);
  const line = () => modalBox().querySelector('.bat-forecast').querySelectorAll('li').map((n) => n.textContent).find((x) => /kendi hava|own air/.test(x));
  assert.equal(line(), 'Hedefin kendi hava savunması: Hava savunma bataryası (SAM) 2');
  const sel = modalBox().querySelectorAll('select').find((x) => x.getAttribute('aria-label') === 'Uçak saldırısı');
  sel.value = 'close';
  fire(sel, 'change');
  await wait(5);
  assert.equal(line(), 'Hedefin kendi hava savunması: Hava savunma bataryası (SAM) 2, Uçaksavar 6');
  fire(modalBox().querySelector('.modal-foot .btn'), 'click');
  await wait(5);
});

test('coklu paneldeki satirin adi iki dilde', () => {
  const src = fs.readFileSync(new URL('../../public/js/panels/multisel-panel.js', import.meta.url), 'utf8');
  assert.match(src, /Kendi tarafı görsün \(\{n\}\)', 'Show to their own party \(\{n\}\)'/);
});
