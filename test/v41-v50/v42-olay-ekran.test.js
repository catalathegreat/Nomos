// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 1.6, 1.8 ekran: "Olay başlat" penceresi, onizleme, suren olay
// kartlari, bulten metni, hazir guncellemenin olaylari; delege hicbirini gormez. GERCEK sunucu kurallariyla (applyOp); sahte olan soket ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const W = await import('../../public/js/world-panel.js');
const CR = await import('../../public/js/crisis-ui.js');
const P = await import('../../public/js/panels/prepared.js');
const { initUndo, runHistory } = await import('../../public/js/undo.js');
const { CRISIS_KINDS } = await import('../../shared/crises.js');
const { getLang, inLang } = await import('../../shared/i18n.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', IRQ: 'Irak', LBN: 'Lübnan' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: (c) => ({ tr: NAMES[c] || c, en: c }), choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let me = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, me || masa), ...(me ? {} : { profiles: st.profiles }) }); };
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const text = (n) => String(n.textContent).replace(/[\u00a0\u202f]/g, ' ');
const sent = (kind) => net.sent.filter((x) => x.kind === kind);

const upd = new FakeEl('div');
upd.id = 'panel-updates';
const updHead = new FakeEl('div');
updHead.className = 'pane-head upd-head';
upd.append(updHead);
dom.body.append(upd);
W.setWorldFocus(() => {});
W.initWorldPanel({ store });
const world = () => upd.querySelector('.cr-world');

const card = (cur, gdp, extra = {}) => ({ currency: cur, model: { on: true }, baseIncome: gdp * 0.02, baseExpense: gdp * 0.019,
  econ: { gdp, gdpGrowth: 4, inflation: 8, interestRate: 7, population: 3e7, budget: gdp * 0.05, exports: gdp * 0.2, imports: gdp * 0.2, laborForce: 1.4e7, unemployed: 1.2e6, tariff: 5 },
  welfare: { stability: 'moderate', socialServices: 'moderate', governmentControl: 'moderate' }, ...extra });

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  await GD.govDialogReady();
  await CR.loadCrisisPlan();
  me = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('gov:update', { id: 'TUR', patch: card('TRY', 4e13) });
  act('gov:update', { id: 'SYR', patch: card('USD', 2e10) });
  act('gov:update', { id: 'LBN', patch: { econ: { gdp: 2e10 } } }); // bagli ekonomisi kapali eski kart
  try { localStorage.clear(); localStorage.setItem('nomos.worldOpen', '1'); } catch { /* yok */ }
  store.reset();
  sync();
  store.setConnected(true);
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try { const r = applyOp(S, masa, { kind, ...data }, { passHash: HASH }); sync(); return r.data || {}; } catch (e) { return { error: e.message, errorEn: e.messageEn || e.message }; }
  };
});

test('her turun simgesi ve haber cumlesi vardir; agirlik ve rakam haberde yazmaz', () => {
  for (const k of CRISIS_KINDS) {
    assert.ok(CR.crisisIcon(k.key).innerHTML.includes('<path'), k.key);
    const n = CR.crisisNews([{ kind: k.key, size: 3, targets: k.scope === 'all' ? [] : ['TUR', 'SYR'] }]);
    assert.match(n, k.scope === 'all' ? /^Dünya: / : /^Türkiye, Suriye: /);
    assert.doesNotMatch(n, /\d|Ağır|undefined/);
    // v49: taslak iki dilli; ulkenin adi da o dilde
    const [tr, en, ...rest] = n.split('\n\n');
    assert.ok(tr && en && !rest.length && tr !== en, n);
    assert.match(en, k.scope === 'all' ? /^World: / : /: [A-Z]/);
  }
  assert.equal(getLang(), 'tr');
});

test('iki olayin haberi: once Turkceleri, sonra Ingilizceleri; ekranin dili degismez', () => {
  const n = CR.crisisNews([{ kind: 'oil', size: 1, targets: [] }, { kind: 'coup', size: 2, targets: ['TUR'] }]).split('\n\n');
  assert.equal(n.length, 4);
  assert.match(n[0], /^Dünya: Petrol/);
  assert.match(n[1], /^Türkiye: Darbe/);
  assert.match(n[2], /^World: Oil/);
  assert.match(n[3], /: There has been a coup/);
  assert.throws(() => inLang('en', () => { throw new Error('x'); }));
  assert.equal(getLang(), 'tr');
});

test('onizleme: dengede kurulmus ulkenin aylik neti 0 yazar, kurus yazmaz', () => {
  const at = (n) => ({ inflation: 8, growth: 4, stability: 3, net: n, share: n / 1e9 });
  const part = (a, b) => CR.effectParts({ before: at(a), after: at(b) }, 'EUR', null).find((p) => p.key === 'net');
  assert.deepEqual([part(-1 / 3, -2.8e8).from, part(0.4, -2.8e8).from].map((x) => x.replace(/[\u00a0\u202f]/g, ' ')), ['€0', '€0']);
});

test('onizleme: bagli ekonomisi kapali eski ulke adiyla ve acma yeriyle yazilir; hepsi kapaliysa Baslat kapali', () => {
  const p = (starts) => { const r = CR.crisisPreview(starts); return [text(r.node), r.ok]; };
  const [mixed, ok] = p([{ kind: 'oil', size: 2, targets: ['TUR', 'LBN'] }]);
  assert.match(mixed, /Etkilenmez, bağlı ekonomisi kapalı: Lübnan\. Ülkenin ekranında/);
  assert.equal(ok, true);
  const [none, off] = p([{ kind: 'oil', size: 2, targets: ['LBN'] }]);
  assert.match(none, /hiçbir ülkeye işlemez.*Etkilenmez, bağlı ekonomisi kapalı: Lübnan/);
  assert.equal(off, false);
  assert.doesNotMatch(p([{ kind: 'oil', size: 2, targets: ['TUR'] }])[0], /Etkilenmez/);
  assert.doesNotMatch(p([{ kind: 'aid', size: 2, targets: ['LBN'] }])[0], /Etkilenmez/, 'yardim kapali kartta da kasaya girer');
});

test('pencere: secim yokken Baslat kapali; dunya olayi varsayilan butun dunya; onizleme oklu; baslat tek islem; bulten metni hazir', async () => {
  W.flushWorld();
  assert.equal(world().children.length, 1, 'olay yokken tek dugme');
  click(field(world(), 'world.crisis'));
  assert.equal(inDialog('crisis.ok').disabled, true);
  click(inDialog('crisis.kind.oil'));
  assert.equal(inDialog('crisis.to.all').getAttribute('aria-pressed'), 'true');
  click(inDialog('crisis.size.3'));
  const prev = () => box().querySelector('.cr-prev');
  assert.match(text(prev()), /Türkiye.*Enflasyon%8▲%14.*Büyüme%4▼%2,3/);
  assert.equal(prev().querySelector('[data-owner="LBN"]'), null, 'bagli ekonomisi kapali ulkeye islemez');
  assert.match(text(prev()), /Etkilenmez, bağlı ekonomisi kapalı: Lübnan\./);
  assert.equal(inDialog('crisis.ok').disabled, false);
  click(inDialog('crisis.ok'));
  await wait(20);
  assert.deepEqual(sent('gov:crisis'), [{ kind: 'gov:crisis', start: [{ kind: 'oil', size: 3, targets: [] }] }]);
  assert.equal(box(), null, 'pencere kapandi');
  W.flushWorld();
  assert.match(text(world().querySelector('.cr-card')), /Petrol şoku.*Ağır.*Bütün dünya.*Bitir/);
  let metin = '';
  const off = store.on('bulletin:compose', (x) => { metin = x; });
  const b = [...dom.body.querySelectorAll('.toast-action')].pop() || document.getElementById('toast-root').querySelector('.toast-action');
  click(b);
  off();
  assert.match(metin, /^Dünya: Petrol fiyatları sıçradı\./);
  assert.equal(sent('bulletin:add').length, 0, 'kendiliginden gonderilmez');
  const id = S.settings.crises[0].id;
  click(field(world(), `world.crisis.end.${id}`));
  await wait(20);
  assert.equal(S.settings.crises, undefined);
  W.flushWorld();
  assert.equal(world().querySelector('.cr-card'), null);
});

test('yalniz secilen ulkeye olay: butun dunya yongasi yok, ulke sart; islemeyen secimde nedeni yazar ve Baslat kapali', () => {
  CR.openCrisisDialog();
  click(inDialog('crisis.kind.currency'));
  assert.equal(inDialog('crisis.to.all').hidden, true);
  assert.equal(inDialog('crisis.ok').disabled, true);
  assert.match(text(box()), /En az bir ülke seçin/);
  click(inDialog('crisis.to.SYR'));
  assert.match(text(box()), /Para krizi bu hâliyle hiçbir ülkeye işlemez: seçilen ülkeler dolar kullanıyor/);
  assert.equal(inDialog('crisis.ok').disabled, true);
  click(inDialog('crisis.to.TUR'));
  assert.match(text(box().querySelector('.cr-prev')), /Türkiye.*Kur1 \$ = .*▼1 \$ = /);
  assert.equal(inDialog('crisis.ok').disabled, false);
  // butun ulkelere islenen olayda ulke secilmez
  click(inDialog('crisis.kind.recession'));
  assert.equal(inDialog('crisis.to.TUR').hidden, true);
  assert.equal(inDialog('crisis.to.all').getAttribute('aria-pressed'), 'true');
});

test('yuvarlaninca ayni yazan deger onizlemede ok almaz ("$1,6 Mr ▼ $1,6 Mr")', () => {
  const at = (net, share) => ({ inflation: 8, growth: 4, stability: 3, net, share });
  const keys = (b) => CR.effectParts({ before: at(1.62e9, 20), after: b }, 'USD', null).map((p) => p.key);
  assert.deepEqual(keys(at(1.6e9, 19.8)), []);
  assert.deepEqual(keys(at(1.2e9, 15)), ['net']);
});

test('onizleme en cok 6 ulke yazar, kalani sayar', () => {
  for (const id of ['IRQ', 'IRN', 'JOR', 'EGY', 'SAU', 'GRC']) act('gov:update', { id, patch: card('USD', 2e10) });
  sync();
  const { node, ok } = CR.crisisPreview([{ kind: 'recession', size: 2, targets: [] }]);
  assert.equal(ok, true);
  assert.equal(node.querySelectorAll('.cr-eff').length, 6);
  assert.match(text(node), /ve 2 ülke daha/);
});

test('ulke penceresi: dugme ulkeyi secili acar; suren olay seridi yalniz dokundugu ulkede; pencere acikken tazelenir', async () => {
  GD.openGovDialog('TUR');
  assert.equal(box().querySelector('[data-part="crises"]'), null);
  act('gov:crisis', { start: [{ kind: 'strike', size: 2, targets: ['TUR'] }] });
  sync();
  await wait(20);
  assert.match(text(box().querySelector('[data-part="crises"]')), /Süren olaylar.*Büyük grev.*Orta/);
  click(inDialog('gov.crisis'));
  assert.equal(inDialog('crisis.to.TUR').getAttribute('aria-pressed'), 'true');
  click(inDialog('crisis.cancel'));
  await wait(5);
  GD.closeGovDialog();
  await wait(5);
  GD.openGovDialog('SYR');
  assert.equal(box().querySelector('[data-part="crises"]'), null);
});

test('haritada gizli ulkenin ekraninda dugme yok; pencere acikken secilen ulke kalkarsa secim butun dunyaya donmez', async () => {
  act('gov:update', { id: 'IRQ', patch: card('USD', 2e11) });
  sync();
  CR.openCrisisDialog({ owner: 'TUR' });
  click(inDialog('crisis.kind.epidemic'));
  assert.equal(inDialog('crisis.ok').disabled, false);
  act('country:update', { code: 'TUR', patch: { hidden: true } });
  sync();
  assert.equal(inDialog('crisis.to.TUR'), null);
  assert.equal(inDialog('crisis.ok').disabled, true, 'olay yeniden secilmeli');
  click(inDialog('crisis.cancel'));
  await wait(5);
  GD.openGovDialog('TUR');
  assert.ok(box());
  assert.equal(inDialog('gov.crisis'), null);
});

test('geri alinca "basladi" bildirimi ve "Bülten yaz" dugmesi kalkar', async () => {
  const toasts = () => text(document.getElementById('toast-root'));
  assert.equal(await CR.startCrises([{ kind: 'strike', size: 2, targets: ['TUR'] }]), true);
  assert.match(toasts(), /Büyük grev başladı.*Bülten yaz/);
  const { answer } = net;
  net.answer = (kind, data) => (kind === 'history:undo' ? { history: { dir: 'undo', label: {}, skipped: [], done: 1 } } : answer(kind, data));
  initUndo();
  store.setHistory({ undo: 1, redo: 0 });
  await runHistory('undo');
  store.setHistory({ undo: 0, redo: 0 });
  assert.doesNotMatch(toasts(), /Büyük grev başladı|Bülten yaz/);
});

test('hazir guncelleme: olay ayni pencereden eklenir ve kaydedilir; yayin onayinda onizleme ve atlanan ulke; cikarinca alan silinir', async () => {
  const { prepared } = act('prepared:save', { title: 'Grev', text: 'Grev başladı.', visibility: { mode: 'public' } });
  sync();
  P.openPreparedSettings(prepared.id);
  await wait(20);
  click(box().querySelector('.prep-add-crisis'));
  click(inDialog('crisis.kind.strike'));
  click(inDialog('crisis.to.SYR'));
  click(inDialog('crisis.ok'));
  await wait(10);
  assert.equal(sent('gov:crisis').length, 0, 'secici hazir guncellemede baslatmaz');
  assert.match(text(box().querySelector('.prep-crises')), /Büyük grev.*Suriye/);
  click(box().querySelectorAll('.modal-foot button')[1]);
  await wait(10);
  assert.deepEqual(S.prepared[0].crises, [{ kind: 'strike', size: 2, targets: ['SYR'] }]);
  P.openPublishConfirm(prepared.id);
  await wait(10);
  assert.match(text(box()), /Ülkelere ne olacak\?.*Büyük grev.*Suriye.*Büyüme%4▼/);
  click(box().querySelectorAll('.modal-foot button')[0]);
  await wait(10);
  act('gov:reset', { id: 'SYR' });
  sync();
  P.openPublishConfirm(prepared.id);
  await wait(10);
  assert.match(text(box()), /hiçbir ülkeye işlemez.*1 ülke atlanır/);
  click(box().querySelectorAll('.modal-foot button')[0]);
  await wait(10);
  P.openPreparedSettings(prepared.id);
  await wait(20);
  click(box().querySelector('.prep-crises button'));
  click(box().querySelectorAll('.modal-foot button')[1]);
  await wait(10);
  assert.equal(S.prepared[0].crises, undefined);
});

test('delege ve "gozuyle bak": dugme, kart ve serit yok', () => {
  const d = makeProfile({ username: 'd1', displayName: 'Türkiye', role: 'delegate', passHash: HASH });
  S.profiles.push(d);
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [d.id], groups: [] } } });
  act('gov:crisis', { start: [{ kind: 'oil', size: 3, targets: [] }] });
  me = d;
  sync();
  W.flushWorld();
  assert.equal(upd.querySelector('.cr-world'), null);
  assert.deepEqual(CR.crisesNow(), []);
  GD.openGovDialog('TUR');
  assert.equal(inDialog('gov.crisis'), null);
  assert.equal(box().querySelector('[data-part="crises"]'), null);
  GD.closeGovDialog();
  me = null;
  sync();
  store.setViewAs(d.id);
  W.paint();
  assert.equal(upd.querySelector('.cr-world'), null);
  store.setViewAs(null);
});
