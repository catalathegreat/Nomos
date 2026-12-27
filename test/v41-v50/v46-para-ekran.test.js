// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v46 Y6 ve K4, ekran: delege kasasini ve her ay geleni, gideni gorur;
// "Ülkeleri kur"da hazir secim yalniz kasa ve butce; masaya "Ülkesine bağla" ve "Kasa ve bütçeyi doldur" onerileri. GERCEK sunucu kurallari ve
// GERCEK veri dosyasi; sahte olan yalniz soket ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const DATA = JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8'));
const { fetch: noFetch } = globalThis;
globalThis.fetch = async (url, ...a) => (String(url).endsWith('ulke-verisi.json') ? { ok: true, json: async () => DATA } : noFetch(url, ...a));

const GD = await import('../../public/js/gov-dialog.js');
const A = await import('../../public/js/desk-asks.js');
const M = await import('../../public/js/gov-model.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { FILL_CASH } = await import('../../shared/gov-real.js');

const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', CHN: 'Çin', IRQ: 'Irak', EGY: 'Mısır', JPN: 'Japonya' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: () => null, choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, viewer || masa), ...(viewer ? {} : { profiles: st.profiles }) }); };
const box = () => modalBox();
const at = (f) => field(box(), f);
const real = (list) => { act('gov:setup', { list: list.map(([id, extra]) => ({ id, kind: 'real', ...extra })) }); sync(); };
const person = (name) => { const p = makeProfile({ username: name, displayName: name, role: 'delegate', passHash: HASH }); S.profiles = [...S.profiles, p]; return p; };
const party = (name, p, country) => { const id = act('faction:create', { faction: { name } }).faction.id; act('faction:update', { id, patch: { ...(p ? { parties: { profiles: [p.id], groups: [] } } : {}), ...(country ? { country } : {}) } }); return id; };
const dial = (k) => box().querySelector(`[data-stat="${k}"]`);

beforeEach(async () => {
  for (let i = 0; i < 3 && modalRoot.childNodes.length; i++) { GD.closeGovDialog(); await wait(5); }
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Para', admin: masa });
  viewer = null;
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  await GD.govDialogReady();
});

test('Y6: delege bos kasada kadrani, nedenini ve her ay geleni, gideni, kalani gorur; baska ulkede hicbiri yok; masada doldurma dugmeleri', async () => {
  const d = person('turkiye');
  real([['TUR'], ['CHN']]);
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [d.id], groups: [] } } });
  viewer = d;
  sync();
  GD.openGovDialog('TUR');
  await wait(30);
  assert.match(dial('budget').textContent, /Kriz Masası henüz girmedi/);
  assert.match(dial('budget').textContent, /ayda /);
  assert.deepEqual(box().querySelectorAll('[data-sum]').map((n) => n.dataset.sum), ['in', 'out', 'left']);
  assert.match(box().querySelector('[data-sum="in"]').textContent, /Her ay gelen\+₺/);
  assert.match(box().querySelector('[data-sum="out"]').textContent, /Her ay giden-₺/);
  assert.equal(box().querySelector('[data-field^="gov.real."]'), null);
  GD.closeGovDialog();
  await wait(5);
  GD.openGovDialog('CHN');
  await wait(30);
  assert.equal(dial('budget'), null, 'baska ulkenin bos kasasi soylenmez');
  assert.equal(box().querySelector('[data-sum]'), null, 'aylik parayi yalniz delegasyon okur');
  GD.closeGovDialog();
  await wait(5);
  viewer = null;
  sync();
  GD.openGovDialog('CHN');
  await wait(30);
  assert.match(box().textContent, /Kasa boş: aylık açık borca yazılır/);
  assert.match(box().textContent, /aylık geliri ve gideri girilmedi/);
  fire(at('gov.real.cash'), 'click');
  await wait(30);
  assert.deepEqual(net.sent.at(-1).list, [{ id: 'CHN', kind: 'real', fill: [...FILL_CASH] }]);
  assert.match(dial('budget').textContent, /oyun değeri/);
  assert.equal(at('gov.real.cash'), null);
  assert.ok(at('gov.real.fill'), 'oteki bos alanlar durur');
});

test('K4: toplu kurulumda hazir secim yalniz kasa ve butce; istek sayi tasimaz; oteki iki secim', async () => {
  const RE = await import('../../public/js/gov-real-ui.js');
  assert.deepEqual([RE.fillOf('cash'), RE.fillOf('empty'), RE.fillOf('game')], [{ fill: [...FILL_CASH] }, {}, { fill: true }]);
  await RE.loadReal();
  const row = RE.realOf('JPN');
  const [cash, empty, game] = ['cash', 'empty', 'game'].map((fill) => RE.startPreview(row, { cur: 'JPY', rate: 150, unit: '¥', fill }));
  act('gov:setup', { list: [{ id: 'JPN', kind: 'real', fill: [...FILL_CASH] }] });
  assert.equal(cash.n, S.govs.JPN.real.fill.length, 'onizleme sunucunun doldurdugu kadar sayar');
  assert.equal(empty.n, 0);
  assert.ok(game.n > 20);
  const picked = [];
  const sw = RE.fillSwitch({ on: 'cash', n: 5, field: 'x', onPick: (v) => picked.push(v) });
  for (const k of RE.FILL_MODES) fire(field(sw, `x.${k}`), 'click');
  assert.deepEqual(picked, ['cash', 'empty', 'game']);
  assert.match(sw.textContent, /Kasa, aylık gelir ve gider boşsa oyun değeriyle dolar/);
});

test('Y6: adi tutan taraflar tek adimda baglanir, tek geri al; bilerek ulkesiz birakilan, elle secilmis ve oynanan ulke onerilmez', () => {
  const [a, b, x, y] = ['tur', 'syr', 'irq', 'egy'].map(person);
  const ids = [party('Türkiye', a), party('Suriye', b), party('Irak', x), party('Mısır', y, '-')];
  act('gov:setup', { list: ['TUR', 'SYR', 'IRQ', 'EGY', 'CHN'].map((id) => ({ id, kind: 'middle', size: 'm' })) });
  act('gov:update', { id: 'IRQ', patch: { delegation: { profiles: [a.id], groups: [] } } });
  const names = (id) => [NAMES[id]];
  const asks = A.unplayed(S, names, []);
  assert.deepEqual(asks.map((r) => [r.id, r.party]), [['TUR', ids[0]], ['SYR', ids[1]]]);
  assert.deepEqual(A.unplayed(S, names, ['TUR']).map((r) => r.id), ['SYR']);
  const list = asks.map(({ id, party: p }) => ({ id, party: p }));
  const before = JSON.stringify(S.govs);
  assert.throws(() => act('gov:player', { list: [...list, { id: 'FRA', party: ids[2] }] }), /bulunamadı/);
  assert.throws(() => act('gov:player', { list: [list[0], list[0]] }), /geçersiz/);
  assert.throws(() => act('gov:player', { list: [] }), /geçersiz/);
  assert.throws(() => applyOp(S, a, { kind: 'gov:player', list }, {}), /yalnız Kriz Masası/);
  assert.equal(JSON.stringify(S.govs), before);
  const history = createHistory();
  const tab = 'sekme_masa_000001';
  const run = (kind, payload = {}) => {
    const snap = captureHistory(S, captureState(S));
    const res = applyOp(S, masa, { kind, ...payload }, kind.startsWith('history:') ? { history: history.forTab(S, masa, tab) } : {});
    history.record(S, { profile: masa, tab, op: { kind, ...payload }, res, before: snap, now: Date.now() });
    return res;
  };
  assert.deepEqual(run('gov:player', { list }).data.changed, ['TUR', 'SYR']);
  assert.deepEqual([S.govs.TUR.delegation.profiles, S.govs.SYR.delegation.profiles], [[a.id], [b.id]]);
  assert.deepEqual(A.unplayed(S, names, []), []);
  run('history:undo');
  assert.equal(JSON.stringify(S.govs), before);
});

test('Y6: kasasi ya da aylik butcesi bos gercek ulkeler onerilir; dolunca duser; hazir tip ve elle kart onerilmez', () => {
  act('gov:setup', { list: [{ id: 'CHN', kind: 'real' }, { id: 'TUR', kind: 'real', fill: [...FILL_CASH] }, { id: 'SYR', kind: 'middle' }] });
  act('gov:update', { id: 'IRQ', patch: { welfare: { stability: 'low' } } });
  assert.deepEqual(A.moneyless(S, []), ['CHN']);
  act('gov:setup', { list: [{ id: 'CHN', kind: 'real', fill: [...FILL_CASH] }] });
  assert.deepEqual(A.moneyless(S, []), []);
});

test('Y6: masanin kasa notu kartin kuralini soyler; yari dolu eski kartta eski cumle; dolu kasada not yok', () => {
  act('gov:setup', { list: [{ id: 'TUR', kind: 'real' }] });
  const g = S.govs.TUR;
  assert.match(M.blankCashNote(g), /borca yazılır/);
  const { up: _u, ...anc } = g.model.anc; // eslint-disable-line no-unused-vars
  assert.match(M.blankCashNote({ ...g, model: { ...g.model, anc } }), /birikmeye başlar/);
  assert.equal(M.blankCashNote({ ...g, econ: { ...g.econ, budget: 5 } }), '');
  assert.equal(M.blankCashNote({ econ: {} }), '');
});

test('Y6, K4: acigi olan ulkede bos kasada butun acik borca eklenen tutardir; dolu kasada vergi onizlemesi yeni borcu ayri soyler', async () => {
  const d = person('abd');
  real([['USA']]);
  act('gov:update', { id: 'USA', patch: { delegation: { profiles: [d.id], groups: [] } } });
  sync();
  GD.openGovDialog('USA');
  await wait(30);
  const left = box().querySelector('[data-sum="left"]').textContent;
  assert.match(left, /^Her ay borca eklenen\$\d/);
  assert.doesNotMatch(box().querySelector('.gov-net-list').textContent, /Yeni borç/);
  assert.match(box().querySelector('[data-policy="tax"]').textContent, /Yüksek: aylık net \+\$/);
  GD.closeGovDialog();
  await wait(5);
  viewer = d;
  sync();
  GD.openGovDialog('USA');
  await wait(30);
  assert.equal(box().querySelector('[data-sum="left"]').textContent, left);
  assert.ok(dial('budget').textContent.includes(`-${left.replace('Her ay borca eklenen', '')}`), dial('budget').textContent);
  GD.closeGovDialog();
  await wait(5);
  viewer = null;
  act('gov:setup', { list: [{ id: 'USA', kind: 'real', fill: [...FILL_CASH] }] });
  sync();
  GD.openGovDialog('USA');
  await wait(30);
  assert.match(box().querySelector('.gov-net-list').textContent, /Yeni borç/);
  assert.match(box().querySelector('[data-policy="tax"]').textContent, /Yüksek: yeni borç -\$/);
});
