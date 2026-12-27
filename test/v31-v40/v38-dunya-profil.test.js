// Nomos: kurgusal Model BM kriz haritasi. SPEC-v38 kisim 2 (B3 uygulamasi): Gelismeler sekmesinde "Dunya" bolumu (ulke
// durumu karolari, siralama, dokununca harita ve ulke durumu penceresi, sessiz haber akisi, gizlilik) ve Kriz Masasinin kart yokken
// gordugu uc hazir baslangic profili (tek gov:update, tek geri al adimi). GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte
// olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi). Rakamlar komitenin kendi senaryosudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const W = await import('../../public/js/world-panel.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState, captureState } = await import('../../server/realtime.js');
const { createHistory, captureHistory } = await import('../../server/undo.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { BWA: 'Botsvana', ZAF: 'Güney Afrika', NAM: 'Namibya', ZWE: 'Zimbabve' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, choices: () => [] });

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null; // null: Kriz Masasi
let A = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const viewFor = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  return { ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) };
};
const sync = () => store.setState(viewFor());
// Sunucunun yamasi gibi: kartlar tam durum olmadan gelir (detail.full yok)
const patchGovs = (...ids) => {
  const v = viewFor();
  const govs = v.govs || {};
  store.applyPatch({ govs: { upsert: ids.filter((id) => govs[id]).map((id) => ({ ...govs[id], id })), remove: ids.filter((id) => !govs[id]) } });
};
const ops = () => net.sent.filter((x) => x.kind.startsWith('gov:'));
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

// Gelismeler paneli (panels/updates.js'in kurdugu basligin yerine sahte baslik)
const upd = new FakeEl('div');
upd.id = 'panel-updates';
const updHead = new FakeEl('div');
updHead.className = 'pane-head zm-pane-head upd-head';
const feed = new FakeEl('section');
feed.className = 'hist-section upd-section upd-feed-section';
upd.append(updHead, feed);
dom.body.append(upd);
const focused = [];
W.setWorldFocus((o) => { focused.push(o); });
W.initWorldPanel({ store });

const section = () => upd.querySelector('.wld-section');
const cardOwners = () => section().querySelectorAll('.wld-card').map((n) => n.dataset.owner);
const cardOf = (o) => section().querySelectorAll('.wld-card').find((n) => n.dataset.owner === o) || null;
const newsTexts = () => section().querySelectorAll('.wld-news-item').map((n) => n.textContent);

beforeEach(async () => {
  await closeAll();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } });
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  try { localStorage.removeItem('nomos.worldSort'); localStorage.setItem('nomos.worldOpen', '1'); } catch { /* yok */ }
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  focused.length = 0;
  net.sent.length = 0;
  net.answer = (kind, data) => {
    try {
      const r = applyOp(S, viewer ? S.profiles.find((p) => p.id === viewer) : masa, { kind, ...data }, { passHash: HASH });
      sync();
      return r.data || {};
    } catch (e) {
      return { error: e.message, errorEn: e.messageEn || e.message };
    }
  };
});

// ---------------------------------------------------------------- 2.2 hazir baslangic profilleri

test('2.2: uc profil (TR+EN ad, tek cumle); yama sunucudan aynen gecer; onizleme istikrar ve kasa yonu', () => {
  assert.deepEqual(M.START_PROFILES.map((p) => p.key), ['rich', 'middle', 'fragile']);
  assert.deepEqual(M.START_PROFILES.map((p) => p.label), ['Zengin sanayi ülkesi', 'Orta gelirli ülke', 'Kırılgan ülke']);
  for (const p of M.START_PROFILES) {
    assert.ok(p.desc.length > 10 && p.desc.endsWith('.'), `${p.key}: tek cumle`);
    const patch = M.profilePatch(p.key);
    assert.notEqual(patch, M.profilePatch(p.key), 'her cagrida yeni kopya');
    assert.equal('currency' in patch, false, 'para birimi verilmezse yazilmaz (USD olcegi)');
    // SPEC-v39 7.1 (bilincli degisiklik): profil kurulumun 2. adimidir (orta buyukluk); yama ~40 alani doldurur ve bagli ekonomiyi acar
    assert.deepEqual(patch.model, { on: true });
    assert.equal(patch.econ.population, 30e6, 'orta buyukluk');
    act('gov:update', { id: 'ZWE', patch });
    const card = S.govs.ZWE;
    assert.deepEqual(card.econ, patch.econ, `${p.key}: ekonomi aynen`);
    assert.deepEqual(card.welfare, patch.welfare, `${p.key}: refah aynen`);
    assert.equal(card.baseIncome, patch.baseIncome);
    assert.equal(card.baseExpense, patch.baseExpense);
    assert.equal(card.model.v, 1, `${p.key}: bagli ekonomi acik`);
    act('gov:reset', { id: 'ZWE' });
  }
  // SPEC-v38 2.2 guncellemesi (SPEC 15): profil yamasi para birimi tasiyabilir; kur varsa tutarlar yerel parada
  const zar = M.profilePatch('middle', { currency: 'ZAR', perUsd: 18 });
  assert.equal(zar.currency, 'ZAR');
  assert.equal(zar.econ.gdp, M.profilePatch('middle').econ.gdp * 18);
  assert.equal(M.profilePatch('yok'), null);
  assert.equal(M.profilePreview('rich').dir, 'up');
  assert.equal(M.profilePreview('middle').dir, null);
  assert.equal(M.profilePreview('fragile').dir, 'down');
  assert.equal(M.profilePreview('fragile').stability, 'low');
});

test('2.2: kart yokken uc profil karti (form yok), Boş başla ve Excel\'den al; SPEC-v39 7.1: profil tipi secer, "Bitti" tek islemle (SPEC-v42: gov:setup) karti dogurur, Durum ekraninda adimlayicilar', async () => {
  await GD.govDialogReady();
  GD.openGovDialog('ZAF');
  const text = box().textContent;
  assert.match(text, /Bu ülke nasıl başlasın\?/);
  assert.doesNotMatch(text, /Hızlı başlangıç/);
  const cards = box().querySelectorAll('.gov-profile');
  assert.deepEqual(cards.map((n) => n.dataset.field), ['gov.profile.rich', 'gov.profile.middle', 'gov.profile.fragile']);
  assert.match(cards[2].textContent, /Kırılgan ülke/);
  assert.match(cards[2].getAttribute('aria-label'), /İstikrar: Düşük, kasa erir/);
  assert.ok(cards[0].querySelector('.gov-m6'), 'kadran onizlemesi');
  for (const f of ['gov.currency', 'gov.econ.budget', 'gov.baseIncome', 'gov.baseExpense', 'gov.econ.gdp']) assert.equal(inDialog(f), null, `form kutusu yok: ${f}`);
  assert.equal(box().querySelectorAll('input').length, 0, 'ilk ekranda yazi kutusu yok');
  assert.ok(inDialog('gov.blank'), 'Boş başla');
  assert.equal(inDialog('gov.blank').textContent, 'Boş başla');
  assert.ok(inDialog('gov.import'), 'Excel\'den al');
  assert.equal(inDialog('gov.import').closest('.gov-more'), null, 'Excel\'den al "..." icinde degil, gorunur kucuk yol');
  click(inDialog('gov.profile.middle'));
  await wait(20);
  assert.equal(ops().length, 0, 'profil yalniz tipi secer (SPEC-v39 7.1, 7.10)');
  assert.equal(inDialog('gov.profile.middle').getAttribute('aria-pressed'), 'true');
  click(inDialog('gov.setup.done'));
  await wait(20);
  // sahip ulkenin parasi (ZAR) ve baslangic kuru; sunucu ayni kuru tohumlar (karar K-A)
  const { seedRate } = await import('../../shared/currencies.js');
  assert.deepEqual(ops(), [{ kind: 'gov:setup', list: [{ id: 'ZAF', kind: 'middle', size: 'm', currency: 'ZAR' }] }], 'tek islem');
  assert.equal(S.settings.fx.rates.ZAR.perUsd, seedRate('ZAR'));
  assert.equal(S.govs.ZAF.model.v, 1);
  assert.equal(S.govs.ZAF.welfare.stability, 'moderate');
  assert.equal(S.govs.ZAF.econ.budget, M.profilePatch('middle', { currency: 'ZAR', perUsd: seedRate('ZAR') }).econ.budget);
  // pencere Durum ekranina doner: kadranlar ve Kriz Masasinin eksi / arti dugmeleri
  assert.ok(box().querySelector('[data-stat="stability"]'), 'istikrar kadrani');
  assert.ok(inDialog('gov.step.welfare.stability.up') && inDialog('gov.step.econ.budget.down'), 'adimlayicilar');
  assert.equal(box().querySelectorAll('.gov-profile').length, 0);
  assert.match(dom.toasts.textContent, /Güney Afrika: "Orta gelirli ülke" ile başladı/);
  // tek geri al adimi: ayni islem gecmise yazilinca tek "geri al" karti tamamen kaldirir
  const admin = makeProfile({ username: 'masa2', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s2 = newSessionData({ name: 'Geri al', admin });
  const history = createHistory();
  const TAB = 'sekmeAnahtari_v38b3_01';
  const { kind, ...payload } = ops()[0];
  const before = captureHistory(s2, captureState(s2));
  const res = applyOp(s2, admin, { kind, ...payload }, {});
  history.record(s2, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: 1_000_000 });
  assert.ok(s2.govs && s2.govs.ZAF, 'kart dogdu');
  applyOp(s2, admin, { kind: 'history:undo' }, { history: history.forTab(s2, admin, TAB) });
  assert.ok(!s2.govs || !s2.govs.ZAF, 'tek geri al karti kaldirir');
});

test('2.2: Boş başla Tüm veriler Ekonomi sekmesini acar (alan yazinca kart dogar); kart bu arada dogduysa profil uygulanmaz', async () => {
  GD.openGovDialog('NAM');
  click(inDialog('gov.blank'));
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'econ');
  assert.ok(inDialog('gov.edit.econ.budget'), 'Ekonomi alanlari (SPEC-v39 Asama 4: kutu kalemle acilir)');
  await closeAll();
  // ikinci sekme karti bu arada dogurdu: profil ustune yazilmaz
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 7 } } });
  sync();
  net.sent.length = 0;
  assert.equal(await GD.startFromProfile('BWA', 'rich'), false);
  assert.equal(ops().length, 0);
  assert.equal(S.govs.BWA.econ.budget, 7);
  // yanit ve yama gelmeden ikinci dokunus (cift tik, yavas ag) ikinci islem gondermez
  net.sent.length = 0;
  net.answer = (kind, data) => applyOp(S, masa, { kind, ...data }, { passHash: HASH }).data || {}; // yama henuz gelmedi: store eski
  const both = await Promise.all([GD.startFromProfile('ZWE', 'fragile'), GD.startFromProfile('ZWE', 'fragile')]);
  assert.deepEqual(both, [true, false]);
  assert.equal(ops().length, 1, 'tek islem');
  sync();
  // delege profil kullanamaz
  viewer = A.profile.id;
  sync();
  net.sent.length = 0;
  assert.equal(await GD.startFromProfile('AGO', 'rich'), false);
  assert.equal(ops().length, 0);
});

// ---------------------------------------------------------------- 2.1 Dunya bolumu

function threeCards() {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 100, gdp: 5000 }, welfare: { stability: 'high' } } });
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 900 }, welfare: { stability: 'moderate' } } });
  act('gov:update', { id: 'NAM', patch: { welfare: { stability: 'low' } } });
}

test('2.1: Dunya bolumu Gelismeler basligindan sonra; karolar istikrara gore; siralama kasa ve ad; karo istikrar olceri, ton yazisi, kasa ve GSYIH', () => {
  threeCards();
  sync();
  W.flushWorld();
  assert.ok(section(), 'bolum var');
  assert.equal(upd.children[1], section(), 'basliktan hemen sonra');
  assert.match(section().querySelector('.zm-sec-label').textContent, /^Dünya3$/);
  assert.deepEqual(cardOwners(), ['BWA', 'ZAF', 'NAM'], 'istikrar: yuksek once');
  const bwa = cardOf('BWA');
  assert.equal(bwa.tagName, 'BUTTON');
  assert.match(bwa.textContent, /Botsvana/);
  assert.ok(bwa.querySelector('.gov-m6.tone-good'), 'olcer yone gore renkli');
  assert.match(bwa.textContent, /Yüksek/);
  assert.match(bwa.textContent, /iyi/, 'renk tek basina kalmaz');
  assert.match(bwa.getAttribute('aria-label'), /^Botsvana, İstikrar: Yüksek iyi, Kasa: 100 Pula, GSYİH: 5\.000 Pula$/);
  assert.equal(cardOf('NAM').querySelector('.wld-line'), null, 'kasa ve GSYIH yoksa satir yok');
  assert.equal(section().querySelector('table'), null, 'tablo degil, karo');
  // siralama: kasa (buyuk once, kasasiz sonda), ad
  click(field(section(), 'world.sort.budget'));
  assert.deepEqual(cardOwners(), ['ZAF', 'BWA', 'NAM']);
  assert.equal(field(section(), 'world.sort.budget').getAttribute('aria-pressed'), 'true');
  click(field(section(), 'world.sort.name'));
  assert.deepEqual(cardOwners(), ['BWA', 'ZAF', 'NAM']);
  assert.equal(localStorage.getItem('nomos.worldSort'), 'name', 'secim hatirlanir');
  click(field(section(), 'world.sort.stability'));
  assert.deepEqual(cardOwners(), ['BWA', 'ZAF', 'NAM']);
});

test('2.1: karoya dokununca harita o ulkeye gider ve ulke durumu penceresi acilir; 6 karodan fazlasi "Tümünü göster"', async () => {
  threeCards();
  sync();
  W.flushWorld();
  click(cardOf('ZAF'));
  await wait(5);
  assert.deepEqual(focused, ['ZAF']);
  assert.equal(box().querySelector('.gov-head-name').textContent, 'Güney Afrika');
  await closeAll();
  for (const code of ['AGO', 'MOZ', 'ZMB', 'MWI', 'LSO']) act('gov:update', { id: code, patch: { welfare: { stability: 'moderate' } } });
  sync();
  W.flushWorld();
  assert.equal(section().querySelectorAll('.wld-card').length, 6, 'ilk bakista 6');
  const more = field(section(), 'world.more');
  assert.equal(more.textContent, 'Tümünü göster (8)');
  click(more);
  assert.equal(section().querySelectorAll('.wld-card').length, 8);
  assert.equal(field(section(), 'world.more').getAttribute('aria-expanded'), 'true');
  click(field(section(), 'world.more'));
  assert.equal(section().querySelectorAll('.wld-card').length, 6);
});

test('2.1: delege ve gozlemci yalniz suzulmus kopyayi gorur: gizli bolum, kasa hareketleri, taban ve tesis rakami yok; delegasyon "Ülkeniz"', () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 4444, gdp: 9999 }, baseIncome: 777777, baseExpense: 333333, welfare: { stability: 'high' }, secret: ['econ'] } });
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 900 }, welfare: { stability: 'moderate' } } });
  act('gov:ledger', { id: 'ZAF', amount: 50, note: 'GizliHareket' });
  for (const role of ['delegate', 'observer']) {
    if (role === 'observer') {
      const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: HASH });
      S.profiles.push(obs);
      viewer = obs.id;
    } else viewer = A.profile.id;
    sync();
    W.flushWorld();
    const text = section().textContent + section().querySelectorAll('.wld-card').map((n) => n.getAttribute('aria-label')).join(' ');
    assert.deepEqual(cardOwners(), ['BWA', 'ZAF'], role);
    assert.match(cardOf('BWA').textContent, /Yüksek/, `${role}: istikrar gorunur`);
    assert.equal(cardOf('BWA').querySelector('.wld-line'), null, `${role}: gizli ekonomi bolumu yok`);
    for (const secret of ['4.444', '9.999', '777', '333', 'GizliHareket', 'Aylık net']) assert.equal(text.includes(secret), false, `${role}: ${secret}`);
    assert.match(cardOf('ZAF').textContent, /950/, `${role}: rakip kasa gorunur`);
    assert.equal(section().querySelector('.wld-mine'), null, `${role}: delegasyon degil`);
  }
  // delegasyon: kendi ulkesinde "Ülkeniz"
  viewer = null;
  act('gov:update', { id: 'ZAF', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  viewer = A.profile.id;
  sync();
  W.flushWorld();
  assert.match(cardOf('ZAF').querySelector('.wld-mine').textContent, /^Ülkeniz$/);
  assert.match(cardOf('ZAF').getAttribute('aria-label'), /Güney Afrika, ülkeniz,/);
  assert.equal(cardOf('BWA').querySelector('.wld-mine'), null);
});

test('2.1: egilim prev\'den: istikrar ve kasa oku, yazi ve renk (delege gorunumunde de)', () => {
  threeCards();
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 60, gdp: 5000 }, welfare: { stability: 'moderate' } } });
  for (const v of [null, A.profile.id]) {
    viewer = v;
    sync();
    W.flushWorld();
    const bwa = cardOf('BWA');
    assert.ok(bwa.querySelector('.wld-stab .gov-arrow.down.tone-bad'), 'istikrar dustu: kirmizi asagi ok');
    assert.ok(bwa.querySelector('.wld-line .gov-arrow.down.tone-bad'), 'kasa azaliyor');
    assert.match(bwa.textContent, /azaldı/);
    // baska ulkenin kasasi delegede yaklasik (SPEC-v46 O5)
    assert.match(bwa.getAttribute('aria-label'), v ? /İstikrar: Orta dikkat düştü, Kasa: yaklaşık 60 Pula azaldı/ : /İstikrar: Orta dikkat düştü, Kasa: 60 Pula azaldı/);
    assert.equal(cardOf('ZAF').querySelector('.gov-arrow'), null, 'prev yoksa ok yok');
  }
});

test('v40 birlesik: tarih geri alininca o tarihten sonranin haberleri ve kasa yonleri duser, donusu haber olmaz', () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  threeCards();
  viewer = A.profile.id;
  sync();
  W.flushWorld();
  const put = (budget, stability, gameDate) => {
    viewer = null;
    act('gov:update', { id: 'ZAF', patch: { econ: { budget }, welfare: { stability } } });
    if (gameDate) act('session:update', { patch: { settings: { gameDate } } });
    delete S.govs.ZAF.prev; // yon yalniz bu sekmenin gozleminden
    viewer = A.profile.id;
    if (gameDate) store.applyPatch({ session: { settings: structuredClone(S.settings) } });
    patchGovs('ZAF');
    W.flushWorld();
  };
  put(1300, 'moderate');
  put(1200, 'low', '1975-04-01');
  assert.deepEqual(newsTexts().length, 2, 'istikrar ve kasa yonu');
  put(1300, 'moderate', '1975-03-01');
  assert.deepEqual(newsTexts(), [], 'geri alinan ayin haberi kalmadi, donus haber olmadi');
  assert.doesNotMatch(cardOf('ZAF').textContent, /arttı|azaldı/);
  viewer = null;
});

test('2.1: sessiz haber akisi: istikrar degisimi ve kasa yonu degisimi tek satir; ayni yon tekrar etmez; tam durumda haber yok; bildirim yok', () => {
  threeCards();
  sync();
  W.flushWorld();
  const toasts = dom.toasts.children.length;
  assert.equal(section().querySelector('.wld-news'), null, 'baslangicta haber yok');
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'moderate' } } });
  patchGovs('BWA');
  W.flushWorld();
  assert.deepEqual(newsTexts(), ['Botsvana istikrarı Yüksek → Orta']);
  // T1: yon ilk kez ogrenildiginde (onceki yon yok) haber yok; yalniz BILINEN yon donunce haber
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 1200 }, welfare: { stability: 'moderate' } } });
  patchGovs('ZAF');
  W.flushWorld();
  assert.deepEqual(newsTexts(), ['Botsvana istikrarı Yüksek → Orta'], 'ilk ogrenilen yon haber degil');
  assert.match(cardOf('ZAF').textContent, /arttı/, 'karo yine yonu gosterir');
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 1500 }, welfare: { stability: 'moderate' } } });
  patchGovs('ZAF');
  W.flushWorld();
  assert.equal(newsTexts().length, 1, 'ayni yon haber degil');
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 1000 }, welfare: { stability: 'moderate' } } });
  patchGovs('ZAF');
  W.flushWorld();
  assert.deepEqual(newsTexts(), ['Güney Afrika kasası azalmaya başladı', 'Botsvana istikrarı Yüksek → Orta'], 'bilinen yon dondu, en yenisi ustte');
  assert.match(cardOf('ZAF').textContent, /azaldı/);
  act('gov:update', { id: 'ZAF', patch: { econ: { budget: 1300 }, welfare: { stability: 'moderate' } } });
  patchGovs('ZAF');
  W.flushWorld();
  assert.equal(newsTexts()[0], 'Güney Afrika kasası artışa geçti', 'yeniden donus de haber');
  // tam durum (yeniden baglanma) yalniz tabani yeniler
  act('gov:update', { id: 'NAM', patch: { welfare: { stability: 'high' } } });
  sync();
  W.flushWorld();
  assert.equal(newsTexts().length, 3);
  assert.equal(dom.toasts.children.length, toasts, 'sessiz: bildirim yok');
  // habere dokununca o ulke
  click(section().querySelectorAll('.wld-news-item')[0]);
  assert.deepEqual(focused, ['ZAF']);
});

test('2.1: gizli bolumdeki degisim delegeye haber olmaz; panel bastan kurulunca bolum yeniden eklenir; kart yoksa kisa not', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 100 }, welfare: { stability: 'high' }, secret: ['econ'] } });
  viewer = A.profile.id;
  sync();
  W.flushWorld();
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 50 } } });
  patchGovs('BWA');
  W.flushWorld();
  assert.equal(section().querySelector('.wld-news'), null, 'gizli kasa haber olmaz');
  // panels/updates.js gozuyle bak ile paneli bastan kurar
  upd.replaceChildren(updHead);
  store.emit('viewAs');
  await wait(5);
  assert.equal(upd.children[1], section(), 'bolum geri geldi');
  viewer = null;
  act('gov:reset', { id: 'BWA' });
  viewer = A.profile.id;
  sync();
  W.flushWorld();
  assert.equal(section().querySelector('.wld-empty').textContent, 'Kriz Masası henüz ülke durumu girmedi.');
});

test('2.1: bolum katlanir: delege ve gozlemcide varsayilan acik, Kriz Masasinda kapali (bulten kutusu ustte kalir); secim hatirlanir', () => {
  threeCards();
  localStorage.removeItem('nomos.worldOpen');
  sync();
  W.flushWorld();
  const toggle = () => field(section(), 'world.toggle');
  assert.equal(toggle().getAttribute('aria-expanded'), 'false', 'Kriz Masasi: kapali');
  assert.equal(section().querySelector('#wld-body').hidden, true);
  assert.equal(section().querySelectorAll('.wld-card').length, 0);
  assert.match(toggle().textContent, /Dünya3/, 'kapaliyken de sayi');
  click(toggle());
  assert.equal(localStorage.getItem('nomos.worldOpen'), '1');
  assert.equal(toggle().getAttribute('aria-expanded'), 'true');
  assert.equal(section().querySelectorAll('.wld-card').length, 3);
  assert.equal(document.activeElement, toggle(), 'odak dugmede kalir');
  localStorage.removeItem('nomos.worldOpen');
  viewer = A.profile.id;
  sync();
  W.flushWorld();
  assert.equal(toggle().getAttribute('aria-expanded'), 'true', 'delege: acik');
  assert.equal(section().querySelectorAll('.wld-card').length, 3);
});

test('saf: worldRow yalniz istikrar, kasa, GSYIH ve prev okur; sortRows degeri olmayani sona koyar', () => {
  const raw = { econ: { budget: 10, gdp: 20 }, baseIncome: 5, ledger: [{ amount: 1, note: 'x' }], welfare: { stability: 'high', corruption: 'low' } };
  const r = W.worldRow({ owner: 'BWA', raw, card: raw }, { nameOf: (c) => NAMES[c] });
  assert.deepEqual(Object.keys(r).sort(), ['budget', 'budgetDir', 'budgetText', 'color', 'gdp', 'gdpText', 'mine', 'name', 'owner', 'stability', 'stabilityBetter', 'stabilityDir', 'stabilityTone'].sort());
  const rows = [
    { name: 'C', stability: '', budget: null },
    { name: 'B', stability: 'low', budget: 5 },
    { name: 'A', stability: 'low', budget: 9 },
    { name: 'D', stability: 'high', budget: null },
  ];
  assert.deepEqual(W.sortRows(rows, 'stability').map((x) => x.name), ['D', 'A', 'B', 'C']);
  assert.deepEqual(W.sortRows(rows, 'budget').map((x) => x.name), ['A', 'B', 'C', 'D']);
  assert.deepEqual(W.sortRows(rows, 'name').map((x) => x.name), ['A', 'B', 'C', 'D']);
});

test('kaynak: baglam notu, em dash yok, LF, her t( iki argumanli, yasak sozcuk yok; world.css tema belirtecleri ve telefon; index.html sirasi; main-app CRLF', () => {
  for (const f of ['public/js/world-panel.js', 'public/css/world.css', 'public/js/gov-dialog.js', 'public/js/gov-model.js']) {
    const src = read(f);
    assert.match(src.split('\n')[0], /Nomos: kurgusal Model BM kriz haritasi\./, `${f}: baglam notu`);
    assert.equal(src.includes('\u2014'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    if (!f.endsWith('.js')) continue;
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /fact[iıİI]on/iu, `${f}: yasak kok`);
      assert.doesNotMatch(m[2], /\b[Rr]ounds?\b/, `${f}: round`);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u, `${f}: tur`);
    }
  }
  const css = read('public/css/world.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], [], 'yalniz tema belirtecleri');
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
  assert.match(phone, /\.wld-grid \{ grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/, 'telefonda iki sutun, tasma yok');
  assert.match(phone, /\.wld-sort-btn, \.wld-news-item, \.wld-more \{ min-height: 44px; \}/);
  assert.match(css, /\.wld-card \{[^}]*min-width: 0;[^}]*min-height: 44px;/);
  const gcss = read('public/css/gov.css');
  assert.match(gcss.slice(gcss.indexOf('@media (max-width: 720px)')), /\.gov-profiles \{ grid-template-columns: minmax\(0, 1fr\); \}/);
  const html = read('public/index.html');
  const at = (f) => html.indexOf(`<link rel="stylesheet" href="/css/${f}">`);
  assert.ok(at('gov.css') > 0 && at('world.css') > at('gov.css') && at('print.css') > at('world.css'));
  const main = fs.readFileSync(new URL('../../public/js/main-app.js', import.meta.url));
  assert.equal(main.toString('utf8').split('\n').filter((l) => l && !l.endsWith('\r')).length, 0, 'main-app.js CRLF');
  assert.match(main.toString('utf8'), /import\('\.\/world-panel\.js'\)\.then\(\(m\) => m\.initWorldPanel\(ctx\)/);
  assert.doesNotMatch(read('public/js/world-panel.js'), /ledger|baseIncome|baseExpense|economyView|\.eff\b|delegation/, 'gizli alan okunmaz');
});

// inceleme-2 (v38 kisim 2 bagimsiz inceleme) D1: Kriz Masasinin kayit noktasi onizlemesinde gorunum ham kartlardir (updatedAt
// her kartta durur); "Ülkeniz" yalniz delege gozunde (gercek delege ya da "gozuyle bak") cikar, onizlemede hicbir karoda cikmaz.
test('inceleme-2 D1: kayit noktasi onizlemesinde hicbir karo "Ülkeniz" degil; delege gozuyle bakista kendi ulkesi yine "Ülkeniz"', async () => {
  threeCards();
  act('gov:update', { id: 'ZAF', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  sync();
  W.flushWorld();
  assert.equal(section().querySelector('.wld-mine'), null, 'Kriz Masasi: yok');
  store.setPreview({ key: 'kayit-1', data: { govs: JSON.parse(JSON.stringify(S.govs)) } });
  W.flushWorld();
  try {
    assert.equal(store.isPreviewing(), true);
    assert.equal(cardOwners().length, 3, 'onizlemede karolar var');
    assert.equal(section().querySelector('.wld-mine'), null, 'onizleme: hicbir karo Ülkeniz degil');
    for (const n of section().querySelectorAll('.wld-card')) assert.doesNotMatch(n.getAttribute('aria-label'), /ülkeniz/);
  } finally {
    store.setPreview(null);
  }
  store.setViewAs(A.profile.id);
  await wait(5);
  W.flushWorld();
  try {
    assert.match(cardOf('ZAF').querySelector('.wld-mine').textContent, /^Ülkeniz$/, 'gozuyle bak: delegenin ulkesi');
    assert.equal(cardOf('BWA').querySelector('.wld-mine'), null);
  } finally {
    store.setViewAs(null);
  }
});
