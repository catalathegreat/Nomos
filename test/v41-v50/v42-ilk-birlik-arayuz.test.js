// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 kol K, arayuz yarisi (gercek moduller sahte DOM'da, sunucu
// kurali gercek applyOp): ikon secicide "Birlik" ve "Kac tane?" (3.3), hatirlanan secim, "Birliksiz", "Aynisini koy" (Shift+tik ve sag
// tik ayni yol), ikondan acilan katalog penceresi ve satira basinca secme (3.1, 3.2), tesisin hazir tutar dugmeleri (3.4).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, map, mapWrap, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const KAT = JSON.parse(fs.readFileSync(new URL('../../public/data/katalog.json', import.meta.url), 'utf8'));
let fetched = 0;
globalThis.fetch = async () => { fetched += 1; return { ok: true, status: 200, json: async () => KAT }; };

const { op } = await import('../../public/js/api.js');
const I = await import('../../public/js/icons.js');
const PP = await import('../../public/js/panels/party-place.js');
const DR = await import('../../public/js/draw.js');
const RD = await import('../../public/js/render.js');
const WC = await import('../../public/js/panels/war-catalog.js');
const WCC = await import('../../public/js/panels/war-catalog-core.js');
const EC = await import('../../public/js/panels/economy-item.js');
const { ICON_UNIT_CATEGORY } = await import('../../shared/units.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  store.setState({ ...filterStateFor(st, viewer || masa), ...(viewer ? {} : { profiles: st.profiles }) });
};
net.answer = (kind, data) => {
  try { const out = applyOp(S, viewer || masa, { kind, ...data }, { passHash: HASH }).data; sync(); return out; } catch (e) { return { error: e.message }; }
};
const fragAppend = FakeEl.prototype.append;
FakeEl.prototype.append = function append(...nodes) { return fragAppend.apply(this, nodes.flatMap((n) => (n && n.isFrag ? [...n.childNodes] : [n]))); };
FakeEl.prototype.click = function click() { fire(this, 'click'); };
document.createDocumentFragment = () => { const f = new FakeEl('div'); f.isFrag = true; return f; };
map.invalidateSize = () => {};
const C = { ...ctx(), op };
RD.initRender(C);
DR.initDraw(C);

let A = '';
let B = '';
beforeEach(async () => {
  modalRoot.replaceChildren();
  mapWrap.replaceChildren();
  dom.toasts.replaceChildren();
  localStorage.clear();
  localStorage.setItem('nomos.lang', 'tr');
  viewer = null;
  store.reset();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  const party = (name, color) => act('party:create', { name, color, account: { username: `u${name.length}${color.slice(1, 5)}`, password: 'Cok-Gizli-Sifre-9173' }, faction: {} }).faction.id;
  A = party('Kuzey', '#14b8a6');
  B = party('Güney', '#dc2626');
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  await wait(2);
});

const at = (lng, lat) => ({ lng, lat });
const field = (root, name) => root.querySelector(`[data-field="${name}"]`);
const force = () => modalBox().querySelector('.zm-pick-force');
const recChips = () => force().querySelectorAll('.zm-force-chip').filter((b) => String(b.dataset.field).startsWith('unit.rec:'));
const picked = () => force().querySelectorAll('.zm-force-chip').filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => b.dataset.field);
const pickIcon = (key) => fire(modalBox().querySelectorAll('.zm-pick-cell').find((b) => b.dataset.key === key), 'click');
const pickParty = (fid) => fire(modalBox().querySelector(`.zm-party-chip[data-party="${fid}"]`), 'click');
const ok = async () => { fire(modalBox().querySelector('.modal-foot .btn.primary'), 'click'); await wait(20); };
const open = async (lng = 35) => { DR.placeMarkerAt(at(lng, 33)); await wait(5); };
const last = () => S.items.at(-1);

// Bos komitede ilk tank: ikon, taraf, katalogdan onerilen ilk tur
async function firstTank() {
  await open();
  pickIcon('zm:armor');
  pickParty(A);
  await wait(20);
  fire(recChips()[0], 'click');
  await ok();
}

test('3.2: eslemedeki her ikon gercekten var', () => {
  for (const key of Object.keys(ICON_UNIT_CATEGORY)) assert.equal(I.getIconDef(key).key, key);
  // eski kayittaki takma ad ("zm:carrier_group") da kategoriyle acilir
  assert.equal(ICON_UNIT_CATEGORY[I.getIconDef('zm:carrier_group').key], 'carrier');
  assert.match(fs.readFileSync(new URL('../../public/js/panels/forces.js', import.meta.url), 'utf8'), /category: unitCategoryOfIcon\(getIconDef\(icon\.key\)\.key\)/);
});

test('3.3: bos komitede ikon, taraf, tur ve Sec; hicbir kayit kendiliginden secili degil; tek islem; ikinci ikonda hepsi hazir', async () => {
  await open();
  pickIcon('zm:armor');
  pickParty(A);
  await wait(20);
  assert.equal(force().hidden, false);
  assert.equal(recChips().length, 6, 'katalogdan alti oneri');
  assert.deepEqual(picked(), ['unit.none', 'unit.count.30'], 'secim masanin');
  const name = recChips()[0].dataset.field.slice('unit.rec:'.length);
  fire(recChips()[0], 'click');
  await ok();
  assert.deepEqual(net.sent.filter((x) => x.kind !== 'layer:create').map((x) => x.kind), ['item:create'], 'tek islem');
  assert.deepEqual(S.unitTypes.map((u) => u.catalogId), [name]);
  assert.deepEqual([last().factionId, last().forces], [A, [{ typeId: S.unitTypes[0].id, count: 30 }]]);
  // ikinci: secici ayni taraf, tur ve sayiyla acilir
  await open(36);
  assert.deepEqual(picked(), [`unit.${S.unitTypes[0].id}`, 'unit.count.30']);
  fire(field(force(), 'unit.count.100'), 'click');
  await ok();
  assert.equal(S.unitTypes.length, 1);
  assert.equal(last().forces[0].count, 100);
  // Shift+tik ve sag tik "Aynisini koy": secicisiz, son secim
  assert.match(DR.sameUnitText(), /^100 x /);
  DR.placeSameAt(at(37, 33));
  await wait(20);
  assert.equal(modalBox(), null, 'secici acilmadi');
  assert.deepEqual([S.items.length, last().factionId, last().forces], [3, A, [{ typeId: S.unitTypes[0].id, count: 100 }]]);
});

test('3.3: oneri bu tarafin haritadaki son turu, yoksa komitenin ilk turu; baska kategori ve bina onermez; katalog onerileri komitenin turleriyle birlikte durur (SPEC-v49 P-9)', async () => {
  const t1 = act('unitType:create', { unitType: { name: 'Eski tank', category: 'tank' } }).unitType.id;
  const t2 = act('unitType:create', { unitType: { name: 'Yeni tank', category: 'tank' } }).unitType.id;
  act('item:create', { item: { type: 'marker', layerId: S.layers[0].id, title: 'x', factionId: B, forces: [{ typeId: t2, count: 7 }], geometry: { type: 'Point', coordinates: [30, 30] } } });
  sync();
  fetched = 0;
  await open();
  pickIcon('zm:armor');
  assert.equal(picked()[0], 'unit.none', 'Tarafsiz: kendiliginden birlik yok');
  pickParty(A);
  // onceki testin hatirladigi secim baska tarafa aitti: komitenin ilk turu
  assert.equal(picked()[0], `unit.${t1}`);
  pickParty(B);
  assert.equal(picked()[0], `unit.${t2}`, 'Guneyin haritadaki son turu');
  pickIcon('zm:bunker');
  assert.equal(force().hidden, true, 'siginakta satir yok');
  await ok();
  assert.ok(!last().forces, 'bina birliksiz');
  assert.ok(fetched <= 1, 'katalog en cok bir kez iner');
});

test('3.3: masanin bu pencerede sectigi tur taraf degisince kalir; Tarafsizda uyari; Birliksiz hatirlanir', async () => {
  await open();
  pickIcon('zm:radar');
  await wait(20);
  fire(recChips()[1], 'click');
  const id = picked()[0];
  assert.equal(force().querySelector('.zm-force-note').hidden, false, 'Tarafsiz: savasmaz uyarisi');
  pickParty(B);
  assert.equal(picked()[0], id);
  assert.equal(force().querySelector('.zm-force-note').hidden, true);
  fire(field(force(), 'unit.none'), 'click');
  await ok();
  assert.ok(!last().forces);
  assert.equal(S.unitTypes.length, 0);
  assert.equal(DR.sameUnitText(), '');
  act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } });
  sync();
  await open(36);
  pickIcon('zm:armor');
  assert.equal(picked()[0], 'unit.none', 'birliksiz seri koyus: sonraki ikonda da birliksiz');
  fire(field(force(), `unit.${S.unitTypes[0].id}`), 'click');
  await ok();
  assert.equal(last().forces.length, 1);
  await open(37);
  assert.equal(picked()[0], `unit.${S.unitTypes[0].id}`, 'tur secilince oneri geri gelir');
  fire(modalBox().querySelectorAll('.modal-foot button')[0], 'click');
  await wait(5);
});

test('3.3: hatirlanan katalog turu bu arada silindiyse (geri alindiysa) yeniden dogar', async () => {
  await firstTank();
  const was = S.unitTypes[0].catalogId;
  S.items = [];
  S.unitTypes = [];
  sync();
  DR.placeSameAt(at(35, 33));
  await wait(20);
  assert.deepEqual(S.unitTypes.map((u) => u.catalogId), [was]);
  assert.equal(last().forces[0].count, 30);
});

test('3.3: delegede satir yok ve istek birlik tasimaz', async () => {
  const p = S.profiles.find((x) => x.role === 'delegate');
  act('profile:update', { id: p.id, patch: { canEdit: true } });
  viewer = S.profiles.find((x) => x.id === p.id);
  sync();
  await open();
  assert.equal(force(), null);
  pickIcon('zm:armor');
  await ok();
  const sent = net.sent.find((x) => x.kind === 'item:create');
  assert.ok(sent && !('unitType' in sent) && !('count' in sent) && !('forces' in sent.item));
  assert.equal(DR.sameUnitText(), '');
});

test('3.1, 3.2: ikondan acilan pencere kategoriyle suzulu; satira basmak secer ve ayrintiyi acar; Enter ekler; genel suzgec bozulmaz', async () => {
  const rows = () => modalBox().querySelectorAll('.kat-row');
  const main = (i) => rows()[i].querySelector('.kat-main');
  const primary = () => modalBox().querySelector('.modal-foot .btn.primary');
  let pr = WC.openCatalogWindow({ single: true, category: 'radar' });
  await wait(20);
  assert.equal(rows().length, KAT.records.filter((r) => r.category === 'radar').length);
  assert.equal(primary().disabled, true);
  fire(main(1), 'click');
  assert.equal(rows()[1].querySelector('.kat-check').checked, true);
  assert.equal(main(1).getAttribute('aria-expanded'), 'true');
  assert.equal(primary().disabled, false, 'Ekle hemen hazir');
  fire(main(2), 'click');
  assert.deepEqual(rows().map((r, i) => (r.querySelector('.kat-detail') ? i : -1)).filter((i) => i >= 0), [2], 'tek ayrinti acik');
  const labels = modalBox().querySelectorAll('.kat-f-label').map((n) => n.textContent);
  assert.ok(labels.includes('Üreten ülke') && !labels.includes('Ülke'));
  const want = rows()[2].dataset.id;
  fire(main(2), 'keydown', { key: 'Enter', preventDefault() {} });
  assert.deepEqual(await pr, [S.unitTypes[0].id]);
  assert.equal(S.unitTypes[0].catalogId, want);
  // "Bütün kategoriler" tek dokunus
  pr = WC.openCatalogWindow({ single: true, category: 'radar' });
  await wait(20);
  const all = field(modalBox(), 'kat.all');
  assert.equal(all.hidden, false);
  fire(all, 'click');
  assert.equal(rows().length, KAT.records.length);
  fire(modalBox().querySelectorAll('.modal-foot button')[0], 'click');
  await pr;
  // genel pencere: hatirlanan suzgec ikon penceresinden etkilenmedi
  pr = WC.openCatalogWindow();
  await wait(20);
  assert.equal(rows().length, KAT.records.length);
  assert.equal(field(modalBox(), 'kat.all').hidden, true);
  // cok secim: satira basmak isaretler, ayrinti kucuk dugmede
  const free = rows().findIndex((r) => r.dataset.id !== want);
  fire(main(free), 'click');
  assert.equal(rows()[free].querySelector('.kat-check').checked, true);
  assert.equal(rows()[free].querySelector('.kat-detail'), null);
  const info = rows()[free].querySelector('.kat-info');
  assert.match(info.getAttribute('aria-label'), /: ayrıntı$/);
  fire(info, 'click');
  assert.ok(rows()[free].querySelector('.kat-detail'));
  fire(main(free), 'click');
  assert.equal(rows()[free].querySelector('.kat-check').checked, false, 'ikinci basis isareti kaldirir');
  fire(modalBox().querySelectorAll('.modal-foot button')[0], 'click');
  await pr;
});

test('3.3: secicideki katalog penceresi tur eklemez, secilen kayit yonga olur', async () => {
  await open();
  pickIcon('zm:artillery');
  pickParty(A);
  await wait(20);
  fire(field(force(), 'unit.catalog'), 'click');
  await wait(20);
  const row = modalBox().querySelectorAll('.kat-row')[9];
  fire(row.querySelector('.kat-main'), 'click');
  assert.equal(modalBox().querySelector('.modal-foot .btn.primary').textContent, 'Bu türü seç');
  await ok();
  assert.equal(S.unitTypes.length, 0, 'komiteye henuz tur eklenmedi');
  assert.equal(picked()[0], `unit.rec:${row.dataset.id}`);
  await ok();
  assert.deepEqual([S.unitTypes.length, S.unitTypes[0].catalogId, last().forces[0].count], [1, row.dataset.id, 30]);
});

test('3.1 sinama: secim yuvarlagi da satir gibi: ayrintiyi acar, Enter ekler; "Bütün kategoriler"den sonra odak suzgecte', async () => {
  const rows = () => modalBox().querySelectorAll('.kat-row');
  const pr = WC.openCatalogWindow({ single: true, category: 'radar' });
  await wait(20);
  fire(field(modalBox(), 'kat.all'), 'click');
  assert.equal(document.activeElement, field(modalBox(), 'kat.category'), 'gizlenen dugmede odak kalmaz');
  const check = (i) => rows()[i].querySelector('.kat-check');
  fire(rows()[1].querySelector('.kat-main'), 'click');
  check(3).checked = true;
  fire(check(3), 'change');
  assert.deepEqual(rows().map((r, i) => (r.querySelector('.kat-detail') ? i : -1)).filter((i) => i >= 0), [3]);
  assert.deepEqual([check(1).checked, check(3).checked], [false, true]);
  const want = rows()[3].dataset.id;
  fire(check(3), 'keydown', { key: 'Enter', preventDefault() {} });
  assert.deepEqual(await pr, [S.unitTypes[0].id]);
  assert.equal(S.unitTypes[0].catalogId, want);
});

test('3.3 sinama: secici acikken baska masa turu ekler ya da silerse yongalar yenilenir; silinen tur secili kalmaz', async () => {
  const t1 = act('unitType:create', { unitType: { name: 'Tank', category: 'tank' } }).unitType.id;
  sync();
  await open();
  pickIcon('zm:armor');
  pickParty(B);
  fire(field(force(), `unit.${t1}`), 'click');
  act('unitType:delete', { id: t1 });
  sync();
  await wait(20);
  assert.equal(picked()[0], 'unit.none', 'silinen tur secili gorunmez');
  assert.equal(recChips().length, 6, 'tur kalmadi: katalog onerisi');
  const rec = recChips()[0];
  fire(rec, 'click');
  const t2 = act('unitType:create', { unitType: WCC.unitTypeFromRecord(KAT.records.find((r) => `unit.rec:${r.id}` === rec.dataset.field), KAT.origins) }).unitType.id;
  sync();
  assert.equal(picked()[0], `unit.${t2}`, 'kayit komiteye eklendi: ayni tur, iki yonga degil');
  assert.ok(!recChips().some((b) => b.dataset.field === rec.dataset.field));
  await ok();
  assert.deepEqual([S.unitTypes.length, last().forces[0].typeId], [1, t2]);
});

test('3.4: tesis Orta secili dogar; dugmeler Rakamlar disinda; tur degisince elle yazilan tutar kalir', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'BWP', econ: { gdp: 12e9 } } });
  const id = act('item:create', { item: { type: 'marker', layerId: S.layers[0].id, title: 'Saha', icon: { key: 'zm:oil_field' }, geometry: { type: 'Point', coordinates: [24, -22] } } }).item.id;
  sync();
  const item = () => S.items.find((i) => i.id === id);
  const h = {
    liveItem: () => item(), countries: { countryAt: () => 'BWA' },
    sendItem: (i, patch) => op('item:update', { id: i, patch }),
    selectControl: (f, options, value, onChange) => { const s = document.createElement('select'); s.dataset.field = f; s.value = value; s.pick = onChange; return s; },
  };
  const card = () => EC.economySection({ item: item(), fullAdmin: true }, h);
  fire(field(card(), 'economy.create'), 'click');
  await wait(10);
  assert.equal(item().economy.income, 1e7);
  const sizes = card().querySelector('.eco-sizes');
  assert.equal(field(sizes, 'economy.size.medium').getAttribute('aria-pressed'), 'true');
  assert.equal(card().querySelector('.eco-numbers .eco-sizes'), null, 'kapali Rakamlar satirinda degil');
  fire(field(card(), 'economy.size.large'), 'click');
  await wait(10);
  field(card(), 'economy.kind').pick('institution');
  await wait(10);
  assert.deepEqual([item().economy.kind, item().economy.income, item().economy.upkeep], ['institution', undefined, 3e7], 'Buyuk boy gidere gecti');
  act('item:update', { id, patch: { economy: { ...item().economy, upkeep: 1234 } } });
  sync();
  assert.match(card().querySelector('.eco-sizes').textContent, /elle yazıldı/);
  field(card(), 'economy.kind').pick('oil');
  await wait(10);
  assert.deepEqual([item().economy.kind, item().economy.upkeep], ['oil', 1234], 'elle yazilan ezilmedi');
  // gelir dugmesi elle yazilmis gidere dokunmaz
  assert.equal(field(card(), 'economy.size.none').getAttribute('aria-pressed'), 'true');
  fire(field(card(), 'economy.size.small'), 'click');
  await wait(10);
  assert.deepEqual([item().economy.income, item().economy.upkeep], [2e6, 1234]);
  assert.equal(field(card(), 'economy.size.small').getAttribute('aria-pressed'), 'true');
});
