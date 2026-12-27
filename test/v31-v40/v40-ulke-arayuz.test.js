// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v40 bolum 4, arayuz: kopukken yazilanin alan alan
// karsilastirilmasi (BR-01), buyuk atlayis ve geriye yazilan tarih pencereleri ile duran ekonomi satiri (BR-02), haritada gizli ulkenin
// Dunya listesinde olmamasi ve birlestirme penceresinin kutusu (B-01). GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan
// yalniz soket ve sayfadir. Rakamlar komitenin kurgusudur.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const DATE = await import('../../public/js/gamedate.js');
const W = await import('../../public/js/world-panel.js');
const JG = await import('../../public/js/countries-joingov.js');
const ui = await import('../../public/js/ui.js');
(await import('../../public/js/undo.js')).initUndo();
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v40aa01';
GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', LBN: 'Lübnan', SYR: 'Suriye' }[c] || c), choices: () => [] });
let S = null;
let masa = null;
let history = null;
let clock = 1e6;
function run(kind, payload = {}) {
  const before = captureHistory(S, captureState(S));
  const op = { kind, ...payload };
  const res = applyOp(S, masa, op, { history: history.forTab(S, masa, TAB) });
  history.record(S, { profile: masa, tab: TAB, op, res, before, now: (clock += 5000) });
  return res;
}
const act = (kind, payload) => run(kind, payload).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, masa), profiles: st.profiles }); store.setHistory(history.info(S, masa, TAB)); };
const gov = (id = 'BWA') => (S.govs || {})[id] || null;
const ops = () => net.sent.map(({ kind, ...x }) => ({ kind, ...x }));
const inDialog = (f) => field(modalBox(), f);
const click = (n) => { assert.ok(n, 'dugme yok'); fire(n, 'click'); };
const put = (f, v) => {
  click(inDialog(f.replace(/^gov\./, 'gov.edit.')));
  const n = inDialog(f);
  n.value = v;
  fire(n, 'input');
  fire(n, 'keydown', { key: 'Enter' });
};
const button = (re) => [...(modalBox() ? modalBox().querySelectorAll('button') : [])].find((b) => re.test(b.textContent));
const toastText = () => dom.toasts.textContent;

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  history = createHistory();
  store.reset();
  sync();
  store.setConnected(true);
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try { const r = run(kind, data); sync(); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
  };
});

// ---------------------------------------------------------------- BR-01

test('BR-01: kopukken yazilan enflasyon, bu arada baskasi tarihi ilerletse de gider; ayni alani baskasi degistirdiyse yalniz o alan duser', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 10, inflation: 5, budget: 0, interestRate: 3 }, baseIncome: 31 } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  store.setConnected(false);
  put('gov.econ.inflation', '7');
  await wait(5);
  assert.equal(store.pendingWrites.unsent, 1);
  act('session:update', { patch: { settings: { gameDate: '2027-02-01' } } }); // oteki masa: kasa 31 oldu
  store.setConnected(true);
  sync();
  await wait(10);
  assert.deepEqual(ops().at(-1), { kind: 'gov:update', id: 'BWA', set: { 'econ.inflation': 7 } });
  assert.deepEqual([gov().econ.inflation, gov().econ.budget], [7, 31], 'ikisi de kaldi');
  assert.equal(toastText(), '', 'cakisma bildirimi yok');
  // iki alan yazildi, birini baskasi da degistirdi
  store.setConnected(false);
  put('gov.econ.inflation', '9');
  put('gov.econ.interestRate', '4');
  await wait(5);
  act('gov:update', { id: 'BWA', set: { 'econ.inflation': 12 } });
  store.setConnected(true);
  sync();
  await wait(700);
  assert.deepEqual([gov().econ.inflation, gov().econ.interestRate], [12, 4]);
  assert.match(toastText(), /"Enflasyon" bölümüne yazdığınız değişiklik gönderilmedi/);
  assert.equal(store.pendingWrites.unsent, 0);
});

test('BR-01: ilk alan yoldayken baska alan yazilir, bu arada baskasi ilk alani degistirir: onun degeri ezilmez', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 10, inflation: 5, interestRate: 3 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  const answer = net.answer;
  let ilk = true;
  net.answer = (kind, data) => {
    const r = answer(kind, data);
    if (kind === 'gov:update' && ilk) {
      ilk = false;
      put('gov.econ.interestRate', '4'); // yanit gelmeden ikinci alan: ayni kuyruk kaydi
    }
    return r;
  };
  put('gov.econ.inflation', '7');
  await wait(700);
  act('gov:update', { id: 'BWA', set: { 'econ.inflation': 12 } });
  sync();
  await wait(700);
  assert.deepEqual(ops().map((x) => x.set), [{ 'econ.inflation': 7 }, { 'econ.interestRate': 4 }], 'giden alan bir daha gitmez');
  assert.deepEqual([gov().econ.inflation, gov().econ.interestRate], [12, 4]);
});

// ---------------------------------------------------------------- BR-02

test('BR-02: bir yildan uzun ileri atlayis onay ister ve ulke sayisini yazar; vazgecince tarih degismez; kisa atlayis sormaz', async () => {
  act('session:update', { patch: { settings: { gameDate: '2026-10-01' } } });
  for (const id of ['BWA', 'SYR', 'LBN']) act('gov:update', { id, patch: { baseIncome: 31 } });
  act('country:update', { code: 'LBN', patch: { hidden: true } });
  sync();
  const p = DATE.setGameDate('2035-10-01');
  await wait(5);
  assert.match(modalBox().textContent, /01\/10\/2026 gününden 01\/10\/2035 gününe, 9 yıl ileri gidecek\. 2 ülkenin ekonomisi 9 yıl işlenecek/);
  assert.equal(await DATE.setGameDate('2027-01-01'), undefined, 'pencere acikken ikinci istek gitmez');
  click(button(/Vazgeç/));
  assert.equal(await p, undefined);
  assert.equal(ops().length, 0);
  await DATE.setGameDate('2027-10-01');
  assert.deepEqual(ops(), [{ kind: 'session:update', patch: { settings: { gameDate: '2027-10-01' } } }], 'tam bir yil: soru yok');
});

test('BR-02: yanlis yildan donus: "Son ilerlemeyi geri al" dogru gune kadar yeniden isler, "buradan devam et" kasayi korur', async () => {
  act('session:update', { patch: { settings: { gameDate: '2026-09-01' } } });
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 0 }, baseIncome: 31 } });
  act('session:update', { patch: { settings: { gameDate: '2035-10-01' } } });
  const jumped = gov().econ.budget;
  sync();
  let p = DATE.setGameDate('2026-10-01');
  await wait(5);
  assert.match(modalBox().textContent, /1 ülkenin ekonomisi 01\/10\/2035 gününe kadar işlendi/);
  click(button(/^Son ilerlemeyi geri al$/));
  await p;
  await wait(20);
  assert.deepEqual([S.settings.gameDate, gov().econ.budget, gov().settledThrough], ['2026-10-01', 31, '2026-10-01']);
  assert.deepEqual(ops().map((x) => x.kind), ['history:undo', 'session:update']);
  // ikinci yol; araya baska hamle girdiyse geri alma yolu sunulmaz
  act('session:update', { patch: { settings: { gameDate: '2035-10-01' } } });
  act('gov:update', { id: 'BWA', set: { 'econ.inflation': 3 } });
  sync();
  p = DATE.setGameDate('2026-11-01');
  await wait(5);
  assert.equal(button(/^Son ilerlemeyi geri al$/), undefined);
  click(button(/^Bugünkü hâlleriyle buradan devam et$/));
  await p;
  assert.deepEqual(ops().at(-1), { kind: 'session:update', patch: { settings: { gameDate: '2026-11-01' } }, fromHere: true });
  assert.ok(gov().econ.budget >= jumped);
  assert.equal(gov().settledThrough, '2026-11-01');
});

test('BR-02: pencere kacirildiysa ulke durumunda gorunur satir ve dugme; "kendiliğinden güncellenir" yazmaz; dugme surdurur', async () => {
  act('session:update', { patch: { settings: { gameDate: '2030-01-01' } } });
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 0, gdp: 5 }, baseIncome: 31 } });
  act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } }); // eski istemci
  sync();
  GD.openGovDialog('BWA');
  const line = modalBox().querySelector('.gov-frozen');
  assert.match(line.textContent, /Ekonomi duruyor: bu ülke 01\/01\/2030 gününe kadar işlendi, oyun tarihi ise 01\/01\/2026/);
  assert.equal(line.closest('.gov-more-body'), null, '"..." menusunde degil');
  assert.doesNotMatch(modalBox().textContent, /kendiliğinden güncellenir/);
  click(inDialog('gov.fromHere'));
  await wait(20);
  assert.deepEqual(ops(), [{ kind: 'gov:fromHere' }]);
  assert.equal(gov().settledThrough, '2026-01-01');
  assert.equal(modalBox().querySelector('.gov-frozen'), null);
  assert.match(modalBox().textContent, /kendiliğinden güncellenir/);
  // donmus haldeyken ilerletmek sessiz kalmaz
  act('session:update', { patch: { settings: { gameDate: '2030-01-01' } } });
  act('session:update', { patch: { settings: { gameDate: '2026-01-01' } } });
  sync();
  await DATE.setGameDate('2026-02-01');
  assert.match(toastText(), /1 ülkenin ekonomisi duruyor/);
});

// ---------------------------------------------------------------- B-01

test('B-01: haritada gizli ulke Dunya listesinde yok; izleyiciye kapali ya da yayin bekleyen ulke durur', () => {
  for (const id of ['BWA', 'SYR', 'LBN']) act('gov:update', { id, patch: { econ: { gdp: 1 } } });
  act('country:update', { code: 'LBN', patch: { hidden: true, visibility: { mode: 'public' } } });
  act('country:update', { code: 'SYR', patch: { visibility: { mode: 'admin' }, pending: { hidden: true } } });
  sync();
  assert.deepEqual(W.worldCards(store.raw, { desk: true }).map((x) => x.owner).sort(), ['BWA', 'SYR']);
  const d = makeProfile({ username: 'delege', displayName: 'Delege', role: 'delegate', passHash: HASH });
  S.profiles.push(d);
  const seen = () => W.worldCards(filterStateFor(buildFullState(S), d)).map((x) => x.owner).sort();
  assert.deepEqual(seen(), ['BWA', 'SYR']);
  // gizleme yalniz Kriz Masasinda: delegenin haritasinda ulke durur, listesinde de
  act('country:update', { code: 'LBN', patch: { visibility: { mode: 'admin' } } });
  assert.deepEqual(seen(), ['BWA', 'LBN', 'SYR']);
});

test('B-01: birlestirme kutusu acik gelir ve ne katilacagini soyler; katilacak sey yoksa kutu yok', async () => {
  const side = (id, name) => ({ kind: 'country', id, name });
  const ask = (tgt = side('LBN', 'Lübnan')) => JG.joinChoice(side('SYR', 'Suriye'), tgt, { ui, state: store.raw });
  act('gov:update', { id: 'SYR', patch: { currency: 'SYP', econ: { gdp: 1 } } });
  sync();
  // SPEC-v46 2: kalkan ulkenin durumu yoksa topraginin resmi degeri gelir; kutu bunu soyler ve kapatilabilir
  const bare = await ask();
  assert.deepEqual([bare.box.checked, bare.auto], [true, true]);
  assert.match(bare.node.textContent, /Lübnan için ülke durumu yok: Suriye, bu toprağın resmi verisindeki nüfus ve GSYİH kadar büyür/);
  assert.equal(await JG.joinChoice(side('IRQ', 'Irak'), side('LBN', 'Lübnan'), { ui, state: store.raw }), null, 'iki tarafta da durum yok');
  act('gov:update', { id: 'LBN', patch: { currency: 'LBP', econ: { gdp: 1 }, secret: ['econ'] } });
  sync();
  // iki ulkenin de yalniz Kriz Masasina acik degisikligi var: delege ikisini de gorur, ulke durumu yine yayini bekler
  for (const code of ['SYR', 'LBN']) act('country:update', { code, patch: { visibility: { mode: 'admin' } } });
  sync();
  const a = await ask();
  assert.deepEqual([a.box.checked, a.later], [true, true]);
  assert.match(a.node.textContent, /^Ülke durumu da katılsın/);
  assert.match(a.node.textContent, /Nüfus, GSYİH, kasa, borç.*Oranlar Suriye ülkesininki kalır/);
  assert.match(a.node.textContent, /Lübnan ekonomisi gizli olduğu için Suriye ekonomisi de gizlenir/);
  assert.match(a.node.textContent, /yayınlanınca katılır/);
  act('fx:update', { rates: { LBP: null } });
  sync();
  assert.match((await ask()).node.textContent, /kur yok: para katılmaz/);
  const layer = act('layer:create', { layer: { name: 'L' } }).layer;
  const it = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer.id, title: 'Trablus', geometry: { type: 'Polygon', coordinates: [[[35, 34], [36, 34], [36, 35], [35, 35], [35, 34]]] } } }).item;
  act('gov:update', { id: it.id, patch: { currency: 'SYP', econ: { gdp: 1 } } });
  sync();
  const b = await ask({ kind: 'item', id: it.id, name: 'Trablus', item: it });
  assert.equal(b.later, false, 'silinen devlet beklemez');
  assert.doesNotMatch(b.node.textContent, /yayınlanınca/);
});

test('B-01: haritada gizli ulke kur tahtasinda kullanan sayilmaz', async () => {
  const FX = await import('../../public/js/fx-panel.js');
  for (const id of ['SYR', 'LBN']) act('gov:update', { id, patch: { currency: 'SYP', econ: { gdp: 1 } } });
  act('country:update', { code: 'LBN', patch: { hidden: true } });
  sync();
  assert.deepEqual(FX.boardRows(store.raw, S.settings.fx).find((r) => r.code === 'SYP').users, ['SYR']);
});
