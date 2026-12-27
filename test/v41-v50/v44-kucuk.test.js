// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 3.3 ve 3.5: telefonda etki oklari, silinen giris (BR-06), iki
// masada tarihin geri alinmasi (BR-07), silinen devletin tesisi (BR-08), sunumda ulke karti (D-23). Sunucu kurallari gercek; butun sayilar kurgudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, modalBox, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { HASH } from '../yardimcilar/v41-s-ortak.js';
import { addM, country } from '../yardimcilar/v41-ortak.js';
import { applyOp, makeProfile, newSessionData } from '../../server/ops.js';
import { buildFullState, captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { mergeCard } from '../../server/undo-gov.js';
import { filterStateFor } from '../../shared/visibility.js';
import { leftAlone } from '../../shared/gov-players.js';

const GN = await import('../../public/js/gov-names.js');
const PD = await import('../../public/js/panels/party-delete.js');
const EI = await import('../../public/js/panels/economy-item.js');
const M = await import('../../public/js/gov-model.js');
const PO = await import('../../public/js/gov-policy.js');
const U = await import('../../public/js/undo.js');
const { partyCards } = await import('../../shared/party.js');
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
GN.setGovNames({ nameOf: (c) => ({ TUR: 'Türkiye', SYR: 'Suriye' })[c] || c, both: () => null, choices: () => [] });

// ---------------------------------------------------------------- BR-06

function table() {
  const masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Deneme', admin: masa });
  const act = (kind, p = {}) => applyOp(s, masa, { kind, ...p }, { passHash: HASH });
  const party = (name, username) => act('party:create', { name, account: { username, password: 'gizli-sifre' }, faction: {} }).data;
  const tr = party('Türkiye', 'turkiye');
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', delegation: { profiles: [tr.profile.id], groups: [] } } });
  act('gov:update', { id: 'SYR', patch: { currency: 'SYP' } });
  const show = () => { const st = buildFullState(s); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); };
  return { s, act, party, id: tr.profile.id, show };
}

test('BR-06: giris ya da grup silinince karttaki olu kimlik ayni islemde gider; oyuncusuz kalan ulke bilinir', () => {
  const { s, act, id, party } = table();
  assert.deepEqual(leftAlone(s, { profiles: [id] }), ['TUR']);
  const r = act('profile:delete', { id });
  assert.equal(s.govs.TUR.delegation, undefined);
  assert.deepEqual([...r.changed.govs], ['TUR']);
  assert.deepEqual(leftAlone(s, { profiles: [id] }), [], 'zaten oyuncusuz');
  // grup: kabinenin son yolu
  const g = act('group:create', { group: { name: 'Kabine' } }).data.group;
  const p = party('Suriye', 'suriye').profile;
  act('profile:update', { id: p.id, patch: { groupIds: [g.id] } });
  act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [], groups: [g.id] } } });
  assert.deepEqual(leftAlone(s, { groups: [g.id] }), ['SYR']);
  assert.deepEqual(leftAlone(s, { profiles: ['baska'], groups: ['baska'] }), []);
  act('group:delete', { id: g.id });
  assert.equal(s.govs.SYR.delegation, undefined);
});

test('BR-06 ekran: silme penceresi ulkeyi soyler; silindikten sonra bildirimde "Ülkeyi aç"', async () => {
  const { act, id, show } = table();
  show();
  net.answer = (kind, data) => { const d = act(kind, data).data; show(); return d; };
  const card = partyCards(store.raw).find((c) => c.accounts.some((a) => a.id === id));
  const done = PD.openDeleteSignIn(card, card.accounts[0]);
  await wait(5);
  assert.match(modalBox().textContent, /Türkiye oyuncusuz kalır/);
  fire(modalBox().querySelector('[data-field="del.go"]'), 'click');
  await done;
  const toast = dom.toasts.children.at(-1);
  assert.match(toast.textContent, /Türkiye oyuncusuz kaldı.*Ülkeyi aç/);
});

// ---------------------------------------------------------------- BR-07

function desks(c) {
  const other = makeProfile({ username: 'masa2', displayName: 'Masa 2', role: 'admin', passHash: HASH });
  c.s.profiles = [...c.s.profiles, other];
  const history = createHistory();
  let clock = 1e6;
  const tab = (me) => (me === other ? 'sekmeAnahtari_v44kucB2' : 'sekmeAnahtari_v44kucA2');
  const act = (kind, p = {}, me = c.admin) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...p };
    const res = applyOp(c.s, me, op, { history: history.forTab(c.s, me, tab(me)) });
    history.record(c.s, { profile: me, tab: tab(me), op, res, before, now: (clock += 5000) });
    return res;
  };
  return { act, other, undo: () => act('history:undo').data.history, redo: () => act('history:redo').data.history };
}

test('BR-07: oteki masa arada ulkeye yazdiysa tarih butun doner, onun yazdigi kalir; farki alinamayan alan adimi durdurmaz', () => {
  const c = country('fragile');
  country('middle', { id: 'GRC', c });
  const d = desks(c);
  const was = structuredClone(c.s.govs);
  const date = c.s.settings.gameDate;
  d.act('session:update', { patch: { settings: { gameDate: addM(date, 3) } } });
  d.act('gov:update', { id: 'TUR', set: { 'health.sanitation': 'high', 'welfare.stability': 'high' } }, d.other);
  const h = d.undo();
  assert.deepEqual([c.s.settings.gameDate, h.skippedCount], [date, 0]);
  assert.deepEqual([c.s.govs.TUR.health.sanitation, c.s.govs.TUR.welfare.stability], ['high', 'high'], 'oteki masanin yazdigi kalir');
  assert.ok(Math.abs(c.s.govs.TUR.econ.budget / was.TUR.econ.budget - 1) < 1e-9);
  assert.equal(c.s.govs.TUR.settledThrough, was.TUR.settledThrough);
  assert.deepEqual(c.s.govs.GRC, was.GRC);
  d.redo();
  assert.equal(c.s.settings.gameDate, addM(date, 3));
  assert.equal(c.s.govs.TUR.health.sanitation, 'high');
  // ayni alani ikisi de degistirdiyse (metin, derece): yalniz tarih adiminda onunki kalir ve kartin gerisi doner
  const [now, from, to] = [{ a: 'c', n: 15 }, { a: 'b', n: 12 }, { a: 'a', n: 10 }];
  assert.equal(mergeCard(now, from, to), null);
  assert.deepEqual(mergeCard(now, from, to, { keep: true }), { a: 'c', n: 13 });
});

test('BR-07: donemeyen ulke varsa tarih de donmez; arada silinen kart engel degildir', () => {
  const c = country('middle');
  country('middle', { id: 'GRC', c });
  const d = desks(c);
  const start = c.s.settings.gameDate;
  d.act('session:update', { patch: { settings: { gameDate: addM(start, 2) } } });
  d.act('gov:model', { id: 'TUR', action: 'rebase' }, d.other);
  const now = structuredClone({ govs: c.s.govs, date: c.s.settings.gameDate });
  const h = d.undo();
  assert.equal(h.applied, 0);
  assert.ok(h.skipped.some((x) => x.kind === 'govs'));
  assert.match(U.resultText(h).text, /^Geri alınamadı: .*Ülke durumu: Türkiye \(sonradan değişti\)/, 'engelleyen ülke adıyla yazar');
  assert.deepEqual({ govs: structuredClone(c.s.govs), date: c.s.settings.gameDate }, now, 'hicbir sey yarim donmedi');
  const c2 = country('middle');
  country('middle', { id: 'GRC', c: c2 });
  const d2 = desks(c2);
  d2.act('session:update', { patch: { settings: { gameDate: addM(start, 1) } } });
  d2.act('gov:reset', { id: 'GRC' }, d2.other);
  assert.equal(c2.s.govs.GRC, undefined);
  d2.undo();
  assert.equal(c2.s.settings.gameDate, start);
});

test('BR-07: vadesi gelip ödenen borç, öteki masa arada yeni borç alsa da tarihle birlikte geri gelir; para çoğalmaz', () => {
  const c = country('middle');
  const d = desks(c);
  const start = c.s.settings.gameDate;
  const take = (due, me) => d.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5e9, rate: 6, due } }, me).data.k;
  const [old, long] = [take(addM(start, 1)), take(addM(start, 20))];
  const cash = c.s.govs.TUR.econ.budget;
  d.act('session:update', { patch: { settings: { gameDate: addM(start, 2) } } });
  assert.deepEqual(c.s.govs.TUR.loans.map((l) => l.k), [long], 'vadesi gelen ödendi');
  const was = c.s.govs.TUR.econ.budget;
  const fresh = take(addM(start, 30), d.other);
  const got = c.s.govs.TUR.econ.budget - was;
  const after = structuredClone(c.s.govs.TUR);
  assert.equal(d.undo().skippedCount, 0);
  assert.deepEqual(c.s.govs.TUR.loans.map((l) => l.k), [old, long, fresh]);
  assert.ok(Math.abs(c.s.govs.TUR.econ.budget - cash - got) < 1);
  d.redo();
  assert.deepEqual(c.s.govs.TUR.loans, after.loans);
  assert.ok(Math.abs(c.s.govs.TUR.econ.budget - after.econ.budget) < 1);
  // adimin dokundugu kalem arada degistiyse kart (ve tarih) donmez
  const card = (loans) => ({ id: 'TUR', loans });
  const L = (k, amount) => ({ k, cur: 'USD', amount });
  assert.equal(mergeCard(card([L('a', 5), L('z', 1)]), card([]), card([L('a', 9)]), { keep: true }), null);
  assert.deepEqual(mergeCard(card([L('z', 1)]), card([L('b', 2)]), card([L('a', 9), L('b', 2)]), { keep: true }).loans, [L('a', 9), L('z', 1)], 'öteki masanın ödediği kalem geri gelmez');
});

// ---------------------------------------------------------------- BR-08

test('BR-08: devleti silinmis tesis "sahibi yok" der, ayligi kimseye yazmaz; delegeye silinmis devlet soylenmez', () => {
  const { s, act, show } = table();
  const layerId = s.layers[0] ? s.layers[0].id : act('layer:create', { layer: { name: 'K' } }).data.layer.id;
  const state = act('item:create', { item: { layerId, type: 'polygon', kind: 'state', title: 'Kuzey', geometry: { type: 'Polygon', coordinates: [[[30, 30], [31, 30], [31, 31], [30, 30]]] } } }).data.item;
  act('gov:update', { id: state.id, patch: { currency: 'USD' } });
  const item = act('item:create', { item: { layerId, type: 'marker', title: 'Fabrika', geometry: { type: 'Point', coordinates: [30.5, 30.4] }, economy: { kind: 'factory', owner: state.id, income: 5e9 } } }).data.item;
  show();
  assert.equal(GN.ownerGone(state.id), false);
  act('item:delete', { id: state.id });
  show();
  assert.equal(GN.ownerGone(state.id), true);
  assert.equal(GN.ownerName(state.id), 'Silinmiş ülke');
  const h = { isAdmin: true, fullAdmin: true, readRow: () => null, countries: null, selectControl: () => document.createElement('select'), textControl: () => document.createElement('input') };
  const sec = EI.economySection({ item: store.rawItem(item.id), fullAdmin: true, editable: true }, h);
  assert.match(sec.textContent, /sahibi yok, seçin/);
  assert.match(sec.textContent, /Sahibi yok: bağlı olduğu ülke silindi/);
  assert.equal(GN.ownerGone('TUR'), false);
  assert.match(read('public/js/render.js'), /tesisi sahipsiz kalır/);
});

test('3.4: ülke penceresi hangi yoldan yüklenirse yüklensin bağlamını alır (tesisi Enter ile koyma haritayı oradan bulur)', async () => {
  GN.initGovNames({ store, map: null });
  const seen = [];
  GN.bindGovDialog({ init: (c) => seen.push(c.store === store), openGovDialog: (id) => id, closeGovDialog: () => {} });
  assert.deepEqual(seen, [true]);
  assert.match(read('public/js/gov-dialog.js'), /bindGovDialog\(\{ openGovDialog, closeGovDialog, init: initGovDialog \}\)/);
  assert.match(read('public/js/main-topbar.js'), /import\('\.\/gov-names\.js'\)/);
});

// ---------------------------------------------------------------- telefon ve sunum

test('3.3: etki satirlari yonunu tasir; telefonda kol oklarla, masaustunde sayiyla yazar', () => {
  const before = { card: { econ: { inflation: 10, gdpGrowth: 3, budget: 1000 } }, money: { monthly: 100 }, calc: {}, eq: {} };
  const after = { card: { econ: { inflation: 12, gdpGrowth: 2, budget: 1000 } }, money: { monthly: 100 }, calc: {}, eq: {} };
  const fx = M.viewEffects(before, after);
  assert.deepEqual(Object.fromEntries(fx.rows.map((r) => [r.key, r.dir])), { 'econ.inflation': 1, 'econ.gdpGrowth': -1 });
  const o = { card: { policy: {} }, desk: true, linked: true, effect: () => fx, why: () => null, icon: () => null, onSet: () => {} };
  const seen = [];
  const arrows = (key, name) => { seen.push(`${key} ${name}`); return document.createElement('i'); };
  assert.match(PO.policyBoard(o).textContent, /enflasyon \+2 puan/);
  assert.doesNotMatch(PO.policyBoard({ ...o, arrows }).textContent, /puan/);
  assert.deepEqual(seen, ['tax Yüksek', 'tax Düşük', 'spend Yüksek', 'spend Düşük']);
  assert.equal(PO.policyHint({ policy: { tax: 1 } }), 'Vergi Yüksek · Kamu harcaması Normal');
});

test('D-23: sunumda dokunulan yer secilmez, yalniz kart icin haber verilir', () => {
  const { show } = table();
  show();
  const seen = [];
  const off = store.on('presentPick', (sel) => seen.push(sel));
  store.select({ kind: 'country', id: 'TUR' });
  assert.deepEqual(seen, [], 'sunum disinda yok');
  store.setPresenting(true);
  store.select({ kind: 'country', id: 'TUR' });
  assert.equal(store.selection, null);
  assert.deepEqual(seen.at(-1), { kind: 'country', id: 'TUR' });
  store.setPresenting(false);
  off();
});

test('sunum ve taraf gozu: ulke adi saglayicisi store.view() okumaz (view bagli ekonomi icin bu adi sorar; ic ice cagri sekmeyi cokertirdi)', () => {
  assert.match(read('public/js/gov-names.js'), /both: \(code\) => C\.getCountryNames\(code, \{ base: true \}\)/);
  assert.match(read('public/js/countries-draft.js'), /const ov = store && !base \? countryView\(code\) : null;/);
});
