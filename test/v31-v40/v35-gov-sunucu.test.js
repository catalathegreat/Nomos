// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v35 asama 1, sunucu: gov:update, gov:reset,
// gov:settle, gov:ledger (yetki, iki dilli ret, birlesme, tavanlar), gelir ve giderin islenmesi (tarih esitligi, 3660 gun, ilk
// isleme yalniz baslatir), geri al (kasa ve islenmis gun), devlet silinince kartin silinmesi, ekonomik tesis alani (Kriz Masasi
// denetimi, delege yolunda silinir), eski oturum bayt uyumu ve oturum disi kopyalar (kayit noktasi, yedek, sablon, proje).
// Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, newSessionData, makeProfile, upgradeSession, roundContent, sanitizeContent, OP_KINDS } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory, historyClass } from '../../server/undo.js';
import { sessionFromProject } from '../../server/routes.js';
import { templateFromSession, sessionFromTemplate } from '../../server/template.js';
import { GOVS_MAX, govBytes, normalizeGov } from '../../shared/gov.js';
import { withServer } from '../yardimcilar/v17-kronoloji-ortak.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const SQ = { type: 'Polygon', coordinates: [[[24, -22], [26, -22], [26, -20], [24, -20], [24, -22]]] };
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v35gov01';
const TAB2 = 'sekmeAnahtari_v35gov02';

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Ekonomi Krizi', admin });
  const d1 = makeProfile({ username: 'botsvana', displayName: 'Botsvana Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: FAKE_HASH });
  s.profiles.push(d1, obs);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, tab = TAB, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = (tab = TAB) => act('history:undo', {}, { tab, ctx: { history: history.forTab(s, admin, tab) } });
  const redo = (tab = TAB) => act('history:redo', {}, { tab, ctx: { history: history.forTab(s, admin, tab) } });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const setDate = (gameDate) => act('session:update', { patch: { settings: { gameDate } } });
  const facility = (economy, extra = {}) => act('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Tesis', economy, ...extra } }).data.item;
  const state = (extra = {}) => act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer.id, geometry: SQ, title: 'Kalahari Cumhuriyeti', ...extra } }).data.item;
  return { s, admin, d1, obs, act, undo, redo, layer, setDate, facility, state, history };
}

// Reddedilen islem iki dilli hata atar ve oturumu bayt bayt degistirmez
function rejects(s, fn, re) {
  const before = ser(s);
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, 'islem reddedilmeliydi');
  assert.ok(typeof err.message === 'string' && typeof err.messageEn === 'string' && err.message && err.messageEn, 'iki dilli hata');
  assert.notEqual(err.message, err.messageEn);
  if (re) assert.match(`${err.message} | ${err.messageEn}`, re);
  assert.equal(ser(s), before, 'reddedilen islem oturumu degistirmez');
  return err;
}

// ---------------------------------------------------------------- islem tablosu

test('islemler kayitli, yalniz Kriz Masasi; geri al sinifi undo', () => {
  for (const k of ['gov:update', 'gov:reset', 'gov:settle', 'gov:ledger']) {
    assert.ok(OP_KINDS.includes(k), k);
    assert.equal(historyClass(k), 'undo', k);
  }
  const { s, d1, obs, act } = scene();
  for (const by of [d1, obs]) {
    rejects(s, () => act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } }, { by }));
    rejects(s, () => act('gov:settle', { through: '2026-01-01' }, { by }));
  }
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  for (const by of [d1, obs]) {
    rejects(s, () => act('gov:reset', { id: 'BWA' }, { by }));
    rejects(s, () => act('gov:ledger', { id: 'BWA', amount: 5 }, { by }));
  }
});

// ---------------------------------------------------------------- gov:update

test('gov:update: gecersiz sahip ve bicim iki dilli reddedilir; oturum degismez', () => {
  const { s, act, layer } = scene();
  for (const id of ['BW', 'bwa', 'TUR-2289', 'ZZZ', 5, undefined, 'i_yokyok0001']) rejects(s, () => act('gov:update', { id, patch: { currency: 'x' } }));
  const region = act('item:create', { item: { type: 'polygon', kind: 'region', layerId: layer.id, geometry: SQ, title: 'Bölge' } }).data.item;
  rejects(s, () => act('gov:update', { id: region.id, patch: { currency: 'x' } }), /Ülke bulunamadı/);
  rejects(s, () => act('gov:update', { id: 'BWA' }));
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { bogus: 1, ledger: [], settledThrough: '2026-01-01' } }), /değiştirilebilir alan yok/);
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { econ: [1] } }), /econ/);
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { relations: {} } }), /relations/);
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { currency: 5 } }), /currency/);
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { baseIncome: -5 } }), /baseIncome/);
  assert.equal('govs' in s, false);
});

test('gov:update: bolum duzeyinde birlesme; null siler; bos kart ve alan kalkar; yalniz gizlilik alani degisince damga korunur', () => {
  const { s, act, d1 } = scene();
  const r1 = act('gov:update', { id: 'BWA', patch: { econ: { gdp: 18e9, budget: 1000 }, currency: 'Pula' } });
  assert.deepEqual(r1.changed.govs, new Set(['BWA']));
  assert.equal(r1.log.action, 'gov:update');
  assert.equal(r1.log.title, 'Botsvana');
  assert.equal(r1.log.titleEn, 'Botswana');
  const c1 = s.govs.BWA;
  assert.ok(Number.isFinite(c1.updatedAt));
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'moderate' } } });
  assert.deepEqual(s.govs.BWA.econ, { gdp: 18e9, budget: 1000 }, 'verilmeyen bolum kalir');
  act('gov:update', { id: 'BWA', patch: { econ: { inflation: 12 } } });
  assert.deepEqual(s.govs.BWA.econ, { inflation: 12 }, 'verilen bolum yenisiyle degisir');
  const stamp = s.govs.BWA.updatedAt;
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, delegation: { profiles: [d1.id, 'p_yokyok0001'] }, secret: ['econ'] } });
  assert.equal(s.govs.BWA.updatedAt, stamp, 'yalniz Kriz Masasi alanlari: damga ayni');
  assert.deepEqual(s.govs.BWA.delegation, { profiles: [d1.id], groups: [] }, 'olmayan giris delegasyondan duser');
  const same = act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  assert.equal(same.readOnly, true, 'degismeyen yama yazilmaz');
  act('gov:update', { id: 'BWA', patch: { econ: null, welfare: null, currency: null, visibility: null, delegation: null, secret: null } });
  assert.equal('govs' in s, false, 'bos kart silinir, son kartla alan kalkar');
  assert.equal(act('gov:update', { id: 'NAM', patch: { econ: {} } }).readOnly, true, 'bos kart dogmaz');
  assert.equal('govs' in s, false);
});

test('gov:update: kart boyu ve kart sayisi tavani buyuteni reddeder, kucultmeyi gecirir', () => {
  const { s, act } = scene();
  const rel = (n, name) => Array.from({ length: n }, (_, i) => ({ name: `${name}${i}`, score: 5 }));
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { relations: rel(250, 'ğ'.repeat(115)) } }), /KB/);
  act('gov:update', { id: 'BWA', patch: { relations: rel(10, 'Ülke') } });
  // dosyadan tavanin ustunde gelen kart kucultulebilir
  s.govs.BWA = { ...s.govs.BWA, relations: rel(250, 'ğ'.repeat(115)) };
  act('gov:update', { id: 'BWA', patch: { relations: rel(200, 'ğ'.repeat(115)) } });
  assert.equal(s.govs.BWA.relations.length, 200);
  for (let i = 0; i < GOVS_MAX; i++) s.govs[`i_dolu${String(i).padStart(6, '0')}`] = { id: 'x', currency: 'x' };
  rejects(s, () => act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } }), /600/);
  rejects(s, () => act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } }), /KB/); // tavanin ustundeki kart buyuyemez
  act('gov:update', { id: 'BWA', patch: { relations: rel(5, 'Ülke'), currency: 'Pula' } }); // var olan kart kuculerek degisebilir
  assert.equal(s.govs.BWA.currency, 'Pula');
});

test('gov:reset: karti siler; kart yoksa salt okunur; geri al geri getirir', () => {
  const { s, act, undo } = scene();
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 5 } } });
  const card = s.govs.BWA;
  const r = act('gov:reset', { id: 'BWA' });
  assert.equal('govs' in s, false);
  assert.equal(r.log.action, 'gov:reset');
  assert.equal(act('gov:reset', { id: 'BWA' }).readOnly, true);
  rejects(s, () => act('gov:reset', { id: 'TUR-2289' }));
  undo();
  assert.equal(s.govs.BWA, card, 'ayni nesne geri gelir');
});

// ---------------------------------------------------------------- gelir ve giderin islenmesi

// SPEC-v36 5 (bilincli degisiklik): ilk baslatma ve aylik isleme artik oyun tarihiyle birlikte (session:update) kendiliginden olur;
// elle gov:settle ayni gun icin zararsiz (salt okunur). Tutar ve hareket satiri kurali ayni.
test('gov:settle: oyun tarihi yoksa ve tarih esit degilse ret; ilk isleme yalniz baslatir; bir ay sonra kasa tam aylik kadar artar', () => {
  const { s, act, setDate, facility } = scene();
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 1000 }, baseIncome: 300000, baseExpense: 100000 } });
  rejects(s, () => act('gov:settle', { through: '2026-01-31' }), /Oyun tarihi yok/);
  const stamp = s.govs.BWA.updatedAt;
  const r0 = setDate('2026-01-31');
  rejects(s, () => act('gov:settle', { through: '2026-01-30' }), /değişti/);
  rejects(s, () => act('gov:settle', { through: 'bozuk' }));
  rejects(s, () => act('gov:settle', { through: '2026-01-31', ids: ['ZAF'] }), /bulunamadı/);
  rejects(s, () => act('gov:settle', { through: '2026-01-31', ids: 'BWA' }));
  facility({ kind: 'mine', owner: 'BWA', income: 2000000, upkeep: 500000 });
  facility({ kind: 'port', owner: 'BWA', income: 1000000, state: 'damaged' });
  facility({ kind: 'oil', owner: 'BWA', income: 9000000, upkeep: 100, state: 'closed' });
  facility({ kind: 'institution', owner: 'BWA', upkeep: 200000 });
  facility({ kind: 'farm', owner: 'ZAF', income: 777 });
  assert.deepEqual(r0.data.settle, { through: '2026-01-31', settled: [], started: ['BWA'] });
  assert.equal(s.govs.BWA.settledThrough, '2026-01-31');
  assert.equal(s.govs.BWA.econ.budget, 1000, 'baslatma tutar yazmaz');
  assert.equal('ledger' in s.govs.BWA, false);
  assert.equal(s.govs.BWA.updatedAt, stamp, 'yalniz islenmis gun: damga ayni');
  assert.equal(act('gov:settle', { through: '2026-01-31' }).readOnly, true, 'ayni gun ikinci kez islenmez');
  const monthly = 300000 - 100000 + (2000000 - 500000) + 500000 + 0 - 200000;
  const r1 = setDate('2026-02-28');
  assert.deepEqual(r1.data.settle.settled, [{ id: 'BWA', amount: monthly, days: 28 }]);
  assert.equal(s.govs.BWA.econ.budget, 1000 + monthly, 'subat tam aylik');
  assert.deepEqual(s.govs.BWA.ledger, [{ date: '2026-02-28', amount: monthly, days: 28 }]);
  assert.equal(s.govs.BWA.settledThrough, '2026-02-28');
  assert.equal(r1.log.action, 'session:update');
  assert.equal(act('gov:settle', { through: '2026-02-28' }).readOnly, true, 'elle isleme ayni gun icin zararsiz');
  assert.equal(s.govs.BWA.econ.budget, 1000 + monthly);
});

test('gov:settle: 3660 gunu asan aralik hicbir karti yazmaz; geri giden tarih iade etmez; metin kasa 0dan baslar; cok kartli baslik', () => {
  const { s, act, setDate, facility } = scene();
  setDate('2026-01-01');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: '190 Million Pula' }, baseIncome: 3100 } });
  act('gov:update', { id: 'ZAF', patch: { baseExpense: 3100 } });
  facility({ kind: 'mine', owner: 'ZAF', income: 6200 });
  act('gov:settle', { through: '2026-01-01' });
  const far = setDate('2036-01-10'); // 3661 gun: tarih degisir, kartlar kendiliginden islenmez (yazim hatasi korumasi)
  assert.deepEqual(far.data.settle, { through: '2036-01-10', settled: [], started: [], skipped: ['BWA', 'ZAF'] });
  assert.equal(s.govs.BWA.settledThrough, '2026-01-01');
  rejects(s, () => act('gov:settle', { through: '2036-01-10' }), /3660/);
  setDate('2036-01-08'); // 3659 gun: gecer
  const ok = act('gov:settle', { through: '2036-01-08', ids: ['BWA'] });
  assert.equal(ok.data.settled.length, 1);
  assert.ok(s.govs.BWA.econ.budget > 0 && typeof s.govs.BWA.econ.budget === 'number', 'metin kasa sayiya doner, 0dan baslar');
  assert.equal(s.govs.ZAF.settledThrough, '2026-01-01', 'listede olmayan kart islenmez');
  setDate('2026-01-02');
  const back = act('gov:settle', { through: '2026-01-02', ids: ['BWA'] });
  assert.equal(back.readOnly, true, 'tarih islenmis gunun gerisinde: iade yok');
  const r = act('gov:settle', { through: '2026-01-02' });
  assert.deepEqual(r.data.settled, [{ id: 'ZAF', amount: 100, days: 1 }]);
  assert.match(r.log.title, /^Güney Afrika/);
  setDate('');
  act('gov:update', { id: 'NAM', patch: { currency: 'Dolar' } });
  assert.equal('settledThrough' in s.govs.NAM, false, 'tarihsizken dogan kart baslamaz');
  const auto = setDate('2036-01-08'); // SPEC-v36 5: ZAF islenir, NAM baslar, BWA zaten bugunde
  assert.deepEqual(auto.data.settle.started, ['NAM']);
  assert.deepEqual(auto.data.settle.settled.map((x) => x.id), ['ZAF']);
  // eski kayittan gelen baslamamis kartlar elle islemede baslar (cok kartli baslik)
  for (const id of ['BWA', 'NAM']) { const { settledThrough: _x, ...rest } = s.govs[id]; s.govs[id] = rest; } // eslint-disable-line no-unused-vars
  const many = act('gov:settle', { through: '2036-01-08' });
  assert.deepEqual(many.data.started, ['BWA', 'NAM']);
  assert.equal(many.data.settled.length, 0);
  assert.equal(many.log.title, '2 ülke'); // SPEC-v37 3.1: ad Ulke durumu
  assert.equal(many.log.titleEn, '2 countries');
});

// SPEC-v36 5: isleme tarihle birlikte; geri al tarihi ve kasayi birlikte geri alir (test/v36-etki-sunucu.test.js ayrintili)
test('gov:settle geri al: kasa, hareket listesi ve islenmis gun birlikte doner; ileri al yeniden yazar', () => {
  const { s, act, undo, redo, setDate, facility } = scene();
  setDate('2026-03-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 500 } } });
  facility({ kind: 'mine', owner: 'BWA', income: 3000 });
  assert.equal(act('gov:settle', { through: '2026-03-31' }).readOnly, true, 'kart dogarken bugunden baslar');
  const before = s.govs.BWA;
  setDate('2026-04-30');
  assert.equal(s.govs.BWA.econ.budget, 3500);
  const after = s.govs.BWA;
  const u = undo();
  assert.equal(u.readOnly, false);
  assert.equal(s.govs.BWA, before, 'kasa ve islenmis gun geri');
  assert.equal(s.govs.BWA.settledThrough, '2026-03-31');
  assert.equal(s.settings.gameDate, '2026-03-31');
  redo();
  assert.equal(s.govs.BWA, after);
});

test('gov:ledger: kasaya elle ekle/cikar; hareket satiri oyun tarihiyle; gecersiz tutar ve kartsiz ulke reddedilir; geri al', () => {
  const { s, act, undo, setDate } = scene();
  rejects(s, () => act('gov:ledger', { id: 'BWA', amount: 5 }), /bulunamadı/);
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 100 } } });
  // SPEC-v39 K-C (bilincli guncelleme): para siniri 1e21 (SPEC-v43'te 1e18'den yukseldi: Iran riyali)
  for (const amount of [0, NaN, '5', 1e21, undefined]) rejects(s, () => act('gov:ledger', { id: 'BWA', amount }));
  rejects(s, () => act('gov:ledger', { id: 'BWA', amount: 5, note: 7 }));
  act('gov:ledger', { id: 'BWA', amount: -40, note: 'Yardım paketi' });
  assert.equal(s.govs.BWA.econ.budget, 60);
  assert.deepEqual(s.govs.BWA.ledger, [{ amount: -40, note: 'Yardım paketi' }], 'oyun tarihi yoksa tarih yok');
  setDate('2026-05-05');
  const r = act('gov:ledger', { id: 'BWA', amount: 15 });
  assert.equal(r.log.action, 'gov:ledger');
  assert.deepEqual(s.govs.BWA.ledger.at(-1), { date: '2026-05-05', amount: 15 });
  undo();
  assert.equal(s.govs.BWA.econ.budget, 60);
  assert.equal(s.govs.BWA.ledger.length, 1);
});

// ---------------------------------------------------------------- devlet ogesi

test('devlet silinince karti ayni islemde silinir; geri al ikisini getirir (item:delete, items:delete, country:batch, kind degisimi)', () => {
  const { s, act, undo, state } = scene();
  const st = state();
  act('gov:update', { id: st.id, patch: { currency: 'Kurgu', econ: { budget: 9 } } });
  const card = s.govs[st.id];
  const r = act('item:delete', { id: st.id });
  assert.ok(r.changed.govs.has(st.id));
  assert.equal('govs' in s, false);
  undo();
  assert.ok(s.items.some((x) => x.id === st.id));
  assert.equal(s.govs[st.id], card, 'kart ve devlet birlikte doner');
  act('items:delete', { ids: [st.id] });
  assert.equal('govs' in s, false);
  undo();
  assert.equal(s.govs[st.id], card);
  act('country:batch', { steps: [{ kind: 'item:delete', id: st.id }] });
  assert.equal('govs' in s, false);
  undo();
  assert.equal(s.govs[st.id], card);
  act('item:update', { id: st.id, patch: { kind: 'region' } });
  assert.equal('govs' in s, false, 'devlet olmaktan cikinca kart silinir');
  undo();
  assert.equal(s.govs[st.id], card);
  assert.equal(s.items.find((x) => x.id === st.id).kind, 'state');
});

test('geri al karti sahipsiz birakmaz: devleti kuran adim, sonradan kart acildiysa geri alinmaz (inUse)', () => {
  const { s, act, undo, state } = scene();
  const st = state({ geometry: { type: 'Polygon', coordinates: [[[-30, -42], [-27, -42], [-27, -39], [-30, -39], [-30, -42]]] } }); // TAB; denizde: toprakta kart devletle dogar (SPEC-v46 3)
  act('gov:update', { id: st.id, patch: { currency: 'Kurgu' } }, { tab: TAB2 });
  const u = undo(TAB);
  assert.equal(u.data.history.skipped[0].why, 'inUse');
  assert.ok(s.items.some((x) => x.id === st.id));
  assert.ok(s.govs[st.id]);
  // kart once silinirse devlet geri alinabilir
  undo(TAB2);
  assert.equal('govs' in s, false);
});

// ---------------------------------------------------------------- ekonomik tesis alani

test('tesis alani: Kriz Masasi yolunda denetlenir; delege yolunda silinir; yalniz rakam degisince damga korunur', () => {
  const { s, act, d1, layer, state } = scene();
  const base = { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Maden' };
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'casino' } } }), /tür/);
  rejects(s, () => act('item:create', { item: { ...base, economy: 'maden' } }));
  rejects(s, () => act('item:create', { item: { ...base, type: 'label', economy: { kind: 'mine' } } }), /ikon/);
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'mine', owner: 'ZZZ' } } }), /Ülke bulunamadı/);
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'mine', owner: 'i_yokyok0001' } } }), /sahibi olan ülke bulunamadı/);
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'mine', income: -1 } } }), /pozitif/);
  rejects(s, () => act('item:create', { item: { ...base, economy: { kind: 'mine', note: 5 } } }));
  const st = state();
  const own = act('item:create', { item: { ...base, economy: { kind: 'mine', owner: st.id, income: 10 } } }).data.item;
  assert.deepEqual(own.economy, { kind: 'mine', owner: st.id, income: 10 });
  const it = act('item:create', { item: { ...base, economy: { kind: 'mine', owner: 'BWA', income: 2e6, upkeep: 5e5 } } }).data.item;
  const stamp = it.updatedAt;
  act('item:update', { id: it.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 3e6, upkeep: 5e5, note: 'gizli not' } } });
  const now = s.items.find((x) => x.id === it.id);
  assert.equal(now.economy.income, 3e6);
  assert.equal(now.updatedAt, stamp, 'yalniz rakam ve not: delegenin ortak damgasi ayni');
  for (const t0 = Date.now(); Date.now() === t0;); // yeni damga ayni milisaniyeye dusmesin (hizli makinede kararsizdi)
  act('item:update', { id: it.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 3e6, state: 'damaged' } } });
  assert.notEqual(s.items.find((x) => x.id === it.id).updatedAt, stamp, 'durum herkese gorunur: damga oynar');
  act('item:update', { id: it.id, patch: { economy: null } });
  assert.equal('economy' in s.items.find((x) => x.id === it.id), false, 'null tesisi kaldirir');
  // delege: olusturmada alan silinir, duzenlemede izinli alan degildir
  const mine = act('item:create', { item: { ...base, economy: { kind: 'mine', owner: 'BWA', income: 1e9 } } }, { by: d1 }).data.item;
  assert.equal('economy' in s.items.find((x) => x.id === mine.id), false, 'delegenin ikonundan tesis alani silinir');
  rejects(s, () => act('item:update', { id: mine.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 1e9 } } }, { by: d1 }), /yetkiniz yok/);
  // toplu ice aktarmada tesis alani alinmaz (dis kimlikler)
  act('bulk:import', { layers: [], items: [{ ...base, economy: { kind: 'mine', owner: 'BWA', income: 5 } }] });
  assert.equal('economy' in s.items.at(-1), false);
});

// ---------------------------------------------------------------- eski kayit ve kopyalar

test('eski oturum: govs alani olmayan oturum ac-kaydet bayt bayt ayni; bos ya da bozuk alan kalkar; devlet anahtari ogeye karsi', () => {
  const { s, act, state, facility } = scene();
  act('country:update', { code: 'BWA', patch: { name: 'Botsvana' } });
  facility(undefined);
  const text = ser(s);
  assert.equal(text.includes('govs'), false);
  assert.equal(text.includes('economy'), false);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text, 'ac-kaydet bayt bayt ayni');
  for (const bad of [{}, [], 'x', null, { bwa: { currency: 'x' } }]) {
    const o = JSON.parse(text);
    o.govs = bad;
    assert.equal(ser(upgradeSession(o, () => {})), text, `bos/bozuk alan kalkar: ${JSON.stringify(bad)}`);
  }
  const st = state();
  const o = JSON.parse(ser(s));
  o.govs = { BWA: { id: 'BWA', currency: 'Pula' }, [st.id]: { currency: 'Kurgu' }, i_yokyok0001: { currency: 'Yok' } };
  const up = upgradeSession(o, () => {});
  assert.deepEqual(Object.keys(up.govs).sort(), ['BWA', st.id].sort());
  const t2 = ser(up);
  assert.equal(ser(upgradeSession(JSON.parse(t2), () => {})), t2, 'kartli oturum da ac-kaydet ayni');
  assert.equal('govs' in sanitizeContent({}), false, 'kayit tasimiyorsa alan yok');
});

test('kayit noktasi ve yedek kartlari tasir; donus kartlari getirir; kart tasimayan eski kayitta bugunku kartlar kalir', () => {
  const { s, act } = scene();
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 100 } } });
  assert.deepEqual(roundContent(s).govs, { BWA: s.govs.BWA });
  act('snapshot:create', { name: 'Önce' });
  const snap = s.snapshots.at(-1);
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 999 } } });
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } });
  const r = act('snapshot:restore', { id: snap.id });
  assert.deepEqual(Object.keys(s.govs), ['BWA']);
  assert.equal(s.govs.BWA.econ.budget, 100);
  assert.ok(r.changed.govs.has('ZAF') && r.changed.govs.has('BWA'));
  // kartsiz ana donus: kartlar kalkar (bos nesne de yazilir)
  const empty = scene();
  empty.act('snapshot:create', { name: 'Kartsız' });
  const snap2 = empty.s.snapshots.at(-1);
  assert.deepEqual(snap2.data.govs, {});
  empty.act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  empty.act('snapshot:restore', { id: snap2.id });
  assert.equal('govs' in empty.s, false);
  // eski bicim kayit (govs yok): bugunku kartlar kalir
  const old = scene();
  old.act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  const { govs: _g, ...noGovs } = roundContent(old.s); // eslint-disable-line no-unused-vars
  old.act('backup:restore', { id: '20261214-101010-000' }, { ctx: { backup: { id: '20261214-101010-000', createdAt: 1, data: noGovs } } });
  assert.deepEqual(old.s.govs.BWA.currency, 'Pula');
  // yedek bicimi (data.govs) ile donus
  old.act('gov:update', { id: 'BWA', patch: { currency: 'Yeni' } });
  old.act('backup:restore', { id: '20261214-101010-001' }, { ctx: { backup: { id: '20261214-101010-001', createdAt: 1, data: { ...noGovs, govs: { BWA: { id: 'BWA', currency: 'Eski' } } } } } });
  assert.equal(old.s.govs.BWA.currency, 'Eski');
});

test('sablon: kartlar gelir; hareketler, islenmis gun ve delegasyon sifirlanir; tesisin durumu sifirlanir, rakamlari gelir', () => {
  const { s, admin, act, d1, facility, setDate } = scene();
  setDate('2026-01-31');
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 100 }, parties: [{ name: 'BDP', ideology: 'Merkez', inGov: true }], delegation: { profiles: [d1.id] }, visibility: { mode: 'custom', allowedProfiles: [d1.id] } } });
  act('gov:settle', { through: '2026-01-31' });
  act('gov:ledger', { id: 'BWA', amount: 50 });
  const f = facility({ kind: 'mine', owner: 'BWA', income: 10, upkeep: 2, state: 'damaged', note: 'n' });
  const { doc } = templateFromSession(s);
  assert.deepEqual(doc.govs, { BWA: { id: 'BWA', updatedAt: s.govs.BWA.updatedAt, econ: { budget: 150 }, parties: [{ name: 'BDP', ideology: 'Merkez', members: '', inGov: true }] } });
  const it = doc.items.find((x) => x.id === f.id);
  assert.deepEqual(it.economy, { kind: 'mine', owner: 'BWA', income: 10, upkeep: 2, note: 'n' });
  const fresh = sessionFromTemplate(JSON.parse(JSON.stringify(doc)), { name: 'Yeni', admin });
  assert.deepEqual(fresh.govs, doc.govs);
  // kartsiz komitenin sablonunda alan yok
  assert.equal('govs' in templateFromSession(scene().s).doc, false);
});

test('proje dosyasi: kartlar ice aktarilir; delegasyon ice alinan girislere gore ayiklanir; alan yoksa eklenmez', () => {
  const profiles = [
    { id: 'p_masa000001', username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH },
    { id: 'p_dele000001', username: 'dele', displayName: 'Delege', role: 'delegate', passHash: FAKE_HASH },
  ];
  const base = { format: 'zorby-map-project', version: 1, name: 'Proje', profiles, layers: [], items: [], countries: {} };
  assert.equal('govs' in sessionFromProject(base), false);
  assert.equal('govs' in sessionFromProject({ ...base, govs: {} }), false);
  const s = sessionFromProject({ ...base, govs: {
    BWA: { id: 'BWA', delegation: { profiles: ['p_dele000001', 'p_yok0000001'] }, econ: { budget: 7 } },
    ZAF: { delegation: { profiles: ['p_yok0000001'] } },
    i_yokyok0001: { currency: 'x' },
  } });
  assert.deepEqual(s.govs, { BWA: { id: 'BWA', delegation: { profiles: ['p_dele000001'], groups: [] }, econ: { budget: 7 } } });
});

test('gercek sunucu: proje dosyasi kartlari ve tesisi tasir (disa ve ice aktarma); delege soketten tesis koyamaz', async () => {
  await withServer({}, async (api) => {
    const created = (await api.http('POST', '/api/sessions', { name: 'Ekonomi', adminUsername: 'masa', adminPassword: 'gizli-sifre-35a' })).data;
    const A = await api.connect(created.token);
    const layer = (await A.opOk('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } })).layer;
    await A.opOk('profile:create', { username: 'dele', password: 'pw-dele-35', role: 'delegate', displayName: 'Delege', canEdit: true });
    await A.opOk('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 1000 }, visibility: { mode: 'public' } } });
    const f = (await A.opOk('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Maden', economy: { kind: 'mine', owner: 'BWA', income: 5 } } })).item;
    const exp = await api.http('GET', `/api/sessions/${created.sessionId}/export`, undefined, { token: created.token });
    assert.equal(exp.status, 200);
    assert.equal(exp.data.govs.BWA.currency, 'Pula');
    const imp = await api.http('POST', '/api/sessions/import', { project: exp.data });
    assert.equal(imp.status, 201, imp.text);
    const s2 = api.srv.db.get(imp.data.sessionId);
    assert.deepEqual(s2.govs, exp.data.govs);
    assert.deepEqual(s2.items.find((x) => x.id === f.id).economy, { kind: 'mine', owner: 'BWA', income: 5 });
    const tok = (await api.http('POST', '/api/login', { code: created.code, username: 'dele', password: 'pw-dele-35' })).data.token;
    const D = await api.connect(tok);
    const mine = (await D.opOk('item:create', { item: { type: 'marker', layerId: layer.id, geometry: pt(), title: 'Benim', economy: { kind: 'mine', owner: 'BWA', income: 1e9 } } })).item;
    assert.equal('economy' in api.srv.db.get(created.sessionId).items.find((x) => x.id === mine.id), false);
    const r = await D.op('gov:update', { id: 'BWA', patch: { econ: { budget: 1e12 } } });
    assert.equal(r.ok, false);
    assert.ok(r.error && r.errorEn && r.error !== r.errorEn, 'iki dilli ret');
    assert.equal(api.srv.db.get(created.sessionId).govs.BWA.econ.budget, 1000);
  });
});

// ---------------------------------------------------------------- asama 1 duzeltmeleri (inceleme A ve B)

test('A-1: gun gun "Gelir ve giderleri isle" toplami tek islemle ayni (artik kartta); kucuk tutar kaybolmaz; geri al artigi da getirir', () => {
  for (const income of [100, 12]) {
    const { s, act, undo, setDate, facility } = scene();
    facility({ kind: 'mine', owner: 'BWA', income });
    act('gov:update', { id: 'BWA', patch: { econ: { budget: 0 } } });
    setDate('2026-12-31');
    act('gov:settle', { through: '2026-12-31' });
    for (let d = 1; d <= 31; d++) {
      const date = `2027-01-${String(d).padStart(2, '0')}`;
      setDate(date);
      act('gov:settle', { through: date });
    }
    assert.equal(s.govs.BWA.econ.budget, income, `aylik ${income}: ocak sonunda tam aylik`);
    assert.equal(s.govs.BWA.settledThrough, '2027-01-31');
    assert.equal('settleCarry' in s.govs.BWA, false, 'tam ayda artik kalmaz');
    assert.equal(s.govs.BWA.ledger.reduce((n, x) => n + x.amount, 0), income, 'hareketlerin toplami da ayni');
    const before = s.govs.BWA;
    setDate('2027-02-01'); // SPEC-v36 5: tarihle birlikte islenir; elle isleme zararsiz
    act('gov:settle', { through: '2027-02-01' });
    if (income === 12) {
      assert.equal(s.govs.BWA.econ.budget, 12, '12/28 = 0,43: tutar yok');
      assert.ok(Math.abs(s.govs.BWA.settleCarry - 12 / 28) < 1e-6, 'artik kartta');
      assert.equal(s.govs.BWA.ledger.length, before.ledger.length, 'sifir tutarda hareket satiri yok');
    }
    undo();
    assert.equal(s.govs.BWA, before, 'geri al: kasa, islenmis gun ve artik birlikte');
    assert.equal(s.settings.gameDate, '2027-01-31');
  }
});

test('A-1: sablon artigi da sifirlar; delegeye giden kopyada artik yok', () => {
  const { s, act, setDate, facility } = scene();
  facility({ kind: 'mine', owner: 'BWA', income: 10 });
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 1 } } });
  setDate('2027-01-01');
  act('gov:settle', { through: '2027-01-01' });
  setDate('2027-01-02');
  act('gov:settle', { through: '2027-01-02' });
  assert.ok(s.govs.BWA.settleCarry);
  const { doc } = templateFromSession(s);
  for (const k of ['settleCarry', 'settledThrough', 'ledger']) assert.equal(k in doc.govs.BWA, false, k);
});

test('A-2: gov:settle kalitilan anahtari (__proto__, constructor, toString) kart saymaz; oturum bayt bayt ayni kalir', () => {
  const { s, act, setDate } = scene();
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 5 } } });
  setDate('2027-01-01');
  for (const bad of ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'bwa']) {
    rejects(s, () => act('gov:settle', { through: '2027-01-01', ids: ['BWA', bad] }), /bulunamadı/);
    rejects(s, () => act('gov:settle', { through: '2027-01-01', ids: [bad] }), /bulunamadı/);
  }
  // SPEC-v36 5: tarih girilince kart kendiliginden baslar; elle isleme ayni gun icin salt okunur
  assert.equal(s.govs.BWA.settledThrough, '2027-01-01');
  assert.equal(act('gov:settle', { through: '2027-01-01', ids: ['BWA'] }).readOnly, true);
});

test('A-6, K5: kart yerinde degistirilmez (olcu onbellegi dogru); yeni kartin anahtar sirasi yuklemedekiyle ayni (ilk ac-kaydet ayni)', () => {
  const { s, act, setDate, facility } = scene();
  const exact = (c) => assert.equal(govBytes(c), Buffer.byteLength(JSON.stringify(c)), 'olcu kartin gercek boyu');
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 5 } } });
  const c = s.govs.BWA;
  assert.deepEqual(Object.keys(c).slice(0, 2), ['id', 'updatedAt']);
  assert.equal(JSON.stringify(normalizeGov(c)), JSON.stringify(c), 'normalizeGov sirasi');
  exact(c);
  const text = ser(s);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text, 'yeni kartli komitenin ilk ac-kaydeti ayni');
  facility({ kind: 'mine', owner: 'BWA', income: 1000 });
  setDate('2027-01-01');
  act('gov:settle', { through: '2027-01-01' });
  exact(s.govs.BWA);
  setDate('2027-01-20');
  act('gov:settle', { through: '2027-01-20' });
  exact(s.govs.BWA);
  act('gov:ledger', { id: 'BWA', amount: 3 });
  exact(s.govs.BWA);
  act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' } } });
  exact(s.govs.BWA);
  const t2 = ser(s);
  assert.equal(ser(upgradeSession(JSON.parse(t2), () => {})), t2);
});

test('K1: ileri al devleti atlarsa kartini da silmez (silme ve kind degisimi); kart ve devlet birlikte kalir', () => {
  for (const del of [(act, id) => act('item:delete', { id }), (act, id) => act('item:update', { id, patch: { kind: 'region' } })]) {
    const { s, act, undo, redo, state } = scene();
    const st = state();
    act('gov:update', { id: st.id, patch: { currency: 'Kurgu' } });
    const card = s.govs[st.id];
    del(act, st.id);
    assert.equal('govs' in s, false);
    undo();
    assert.equal(s.govs[st.id], card);
    act('item:update', { id: st.id, patch: { title: 'Başka sekmede yeni ad' } }, { tab: TAB2 });
    const r = redo();
    const it = s.items.find((x) => x.id === st.id);
    if (it && it.kind === 'region') { // v49: tur degisikligi yeni ada takilmaz; kart devletle birlikte kalkar
      assert.deepEqual([it.title, 'govs' in s, r.data.history.skippedCount], ['Başka sekmede yeni ad', false, 0]);
      continue;
    }
    assert.equal(it && it.kind, 'state', 'devlet atlandi');
    assert.equal(s.govs[st.id], card, 'kart da atlandi: devlet kartsiz kalmaz');
    assert.deepEqual(r.data.history.skipped.map((x) => x.kind).sort(), ['govs', 'items']);
  }
});

test('K2: geri al kart sayisi tavanini (600) asmaz; iki sekmede yeni kart araya girince geri konan kart atlanir (limit)', () => {
  const { s, act, undo } = scene();
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  for (let i = 0; i < GOVS_MAX - 1; i++) s.govs[`i_dolu${String(i).padStart(6, '0')}`] = { id: `i_dolu${String(i).padStart(6, '0')}`, currency: 'x' };
  assert.equal(Object.keys(s.govs).length, GOVS_MAX);
  act('gov:reset', { id: 'BWA' });
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } }, { tab: TAB2 });
  const r = undo();
  assert.equal(Object.keys(s.govs).length, GOVS_MAX);
  assert.equal('BWA' in s.govs, false);
  assert.deepEqual(r.data.history.skipped.map((x) => x.why), ['limit']);
});

test('K3: geri al gizlilik kurali kartin gizli bolumune, devlet ogesinin gorunurlugune ve tesis rakamlarina da bakar', () => {
  const skippedWhy = (r) => r.data.history.skipped.map((x) => `${x.kind}:${x.why}`);
  // 1. herkese acik kart, gizli ekonomi; delegasyon grubuna sonradan giren d1 eski butceyi gormez
  {
    const { s, act, undo, d1 } = scene();
    const g = act('group:create', { group: { name: 'Botsvana heyeti' } }).data.group;
    act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, secret: ['econ'], delegation: { profiles: [], groups: [g.id] }, econ: { budget: 111 } } });
    act('gov:update', { id: 'BWA', patch: { econ: { budget: 222 } } });
    act('profile:update', { id: d1.id, patch: { groupIds: [g.id] } }, { tab: TAB2 });
    assert.deepEqual(skippedWhy(undo()), ['govs:widened']);
    assert.equal(s.govs.BWA.econ.budget, 222);
  }
  // 1b. delegasyonda zaten olan d1 icin geri al uygulanir (kayit aninda tamamini goruyordu)
  {
    const { s, act, undo, d1 } = scene();
    act('gov:update', { id: 'BWA', patch: { visibility: { mode: 'public' }, secret: ['econ'], delegation: { profiles: [d1.id] }, econ: { budget: 111 } } });
    act('gov:update', { id: 'BWA', patch: { econ: { budget: 222 } } });
    assert.deepEqual(skippedWhy(undo()), []);
    assert.equal(s.govs.BWA.econ.budget, 111);
  }
  // 2. devlet karti: devlet gizliyken kaydedilen adim, devlet acilinca geri alinmaz
  {
    const { s, act, undo } = scene();
    const hid = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
    const st = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: hid.id, geometry: SQ, title: 'Gizli devlet' } }).data.item;
    act('gov:update', { id: st.id, patch: { visibility: { mode: 'public' }, econ: { budget: 111 } } });
    act('gov:update', { id: st.id, patch: { econ: { budget: 222 } } });
    act('layer:update', { id: hid.id, patch: { visibility: { mode: 'public' } } }, { tab: TAB2 });
    assert.deepEqual(skippedWhy(undo()), ['govs:widened']);
    assert.equal(s.govs[st.id].econ.budget, 222);
  }
  // 2b. gizli bolumlu devlet karti: kayit aninda hic gormeyen d1 sonradan kismen gorecek olsa da geri alinmaz
  {
    const { s, act, undo } = scene();
    const hid = act('layer:create', { layer: { name: 'Gizli', visibility: { mode: 'admin' } } }).data.layer;
    const st = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: hid.id, geometry: SQ, title: 'Gizli devlet' } }).data.item;
    act('gov:update', { id: st.id, patch: { visibility: { mode: 'public' }, secret: ['econ'], econ: { budget: 1 }, currency: 'Eski' } });
    act('gov:update', { id: st.id, patch: { currency: 'Yeni' } });
    act('layer:update', { id: hid.id, patch: { visibility: { mode: 'public' } } }, { tab: TAB2 });
    assert.deepEqual(skippedWhy(undo()), ['govs:widened']);
    assert.equal(s.govs[st.id].currency, 'Yeni');
  }
  // 3. tesis rakamlari: sahibin delegasyonuna sonradan giren d1 eski geliri gormez; rakamsiz alan (baslik) degisikligi etkilenmez
  {
    const { s, act, undo, d1, facility } = scene();
    const g = act('group:create', { group: { name: 'Botsvana heyeti' } }).data.group;
    act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [], groups: [g.id] }, currency: 'Pula' } });
    const f = facility({ kind: 'mine', owner: 'BWA', income: 10 });
    act('item:update', { id: f.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 20 } } });
    act('profile:update', { id: d1.id, patch: { groupIds: [g.id] } }, { tab: TAB2 });
    assert.deepEqual(skippedWhy(undo()), ['items:widened']);
    assert.equal(s.items.find((x) => x.id === f.id).economy.income, 20);
  }
  // 3b. kayit aninda delegasyonda olan d1: tesis rakami geri alinir
  {
    const { s, act, undo, d1, facility } = scene();
    act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] }, currency: 'Pula' } });
    const f = facility({ kind: 'mine', owner: 'BWA', income: 10 });
    act('item:update', { id: f.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 20 } } });
    assert.deepEqual(skippedWhy(undo()), []);
    assert.equal(s.items.find((x) => x.id === f.id).economy.income, 10);
  }
});

test('K4: sahibi silinmis devlet olan tesis, sahibi degistirilmeden duzenlenebilir; baska olmayan devlete atanamaz', () => {
  const { s, act, state, facility } = scene();
  const st = state();
  // denizde: devletin topragindaki tesis, devlet silinince topragin yeni sahibine gecer (SPEC-v46 2)
  const f = facility({ kind: 'mine', owner: st.id, income: 10 }, { geometry: pt(-30, -30) });
  act('item:delete', { id: st.id });
  act('item:update', { id: f.id, patch: { economy: { kind: 'mine', owner: st.id, income: 15, state: 'damaged' } } });
  assert.deepEqual(s.items.find((x) => x.id === f.id).economy, { kind: 'mine', owner: st.id, income: 15, state: 'damaged' });
  rejects(s, () => act('item:update', { id: f.id, patch: { economy: { kind: 'mine', owner: 'i_yokyok0002', income: 15 } } }), /sahibi olan ülke bulunamadı/);
  rejects(s, () => act('item:create', { item: { type: 'marker', layerId: s.layers[0].id, geometry: pt(), title: 'Yeni', economy: { kind: 'mine', owner: st.id } } }), /sahibi olan ülke bulunamadı/);
});
