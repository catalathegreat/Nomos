// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v36 6.6 genel arayuz sadelestirme (asama 2B):
// catisma penceresinin secim davranisi ve metinleri, Kriz Masasinin Baslangic karti, Komutanliklar tanitiminin kapanmasi,
// Savas sekmesindeki yinelenen taraf satirlarinin Taraflar'a tasinmasi, eslestirme seridi ve Bilanco ozeti, ust cubuk ve
// telefon stilleri. Sahte DOM ve sahte soket: v25-komutanlik-ortak.js sahnesi; catisma soyut oyun puanidir.
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ADMIN, BLUE, ctx, dom, field, mk, modalBox, modalRoot, setWorld, store, treeHost, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const ROOT = new URL('../../', import.meta.url);
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const B = await import('../../public/js/battle.js');
const LP = await import('../../public/js/panels/layers.js');
const T = await import('../../public/js/panels/command-tree.js');
const SC = await import('../../public/js/panels/start-card.js');
const PM = await import('../../public/js/panels/party-match.js');
const WT = await import('../../public/js/panels/war-tally.js');
const { setLang } = await import('../../shared/i18n.js');
const inLang = (lang, fn) => { setLang(lang, { reload: false }); try { return fn(); } finally { setLang('tr', { reload: false }); } };

// Savas paneli bolumleri yerlestirirken before/after kullanir (v24-taraf-arayuz-2 kalibi)
if (!FakeEl.prototype.before) FakeEl.prototype.before = function before(...nodes) { for (const n of nodes) this.parentNode.insertBefore(n, this); };
if (!FakeEl.prototype.after) FakeEl.prototype.after = function after(...nodes) { for (const n of nodes.reverse()) this.parentNode.insertBefore(n, this.nextSibling); };

// komutanliksiz duz liste: iki sutunda da her birlik satiri cizilir
const flat = () => [
  mk('u1', 14, { title: 'Alfa 1', forces: [{ typeId: 't_inf', count: 100 }] }),
  mk('u2', 16, { title: 'Alfa 2', forces: [{ typeId: 't_inf', count: 300 }] }),
  mk('e1', 30, { title: 'Kızıl 1', factionId: 'f_red', forces: [{ typeId: 't_inf', count: 70 }] }),
];
const HOSTILE = { 'f_blue|f_red': 'hostile', 'f_red|f_blue': 'hostile' };
const startCard = () => dom.body.querySelector('#start-tasks');

before(() => {
  setWorld();
  LP.init({});
  T.initCommandTree(ctx());
});

beforeEach(() => {
  localStorage.removeItem(SC.LS_START_TASKS);
  localStorage.removeItem(T.LS_INTRO);
});

// ================================================================ catisma penceresi

test('saf: oteki kuvvet yazisi, birlik turu alt yazisi, sayac, deger metni ve siralama yardimcilari', () => {
  assert.equal(B.takenText('a'), 'Kuvvet B\'de');
  assert.equal(B.takenText('b'), 'Kuvvet A\'da');
  assert.equal(B.itemMetaText(4, 36705), '4 birlik türü · savaş değeri 36.705');
  assert.equal(inLang('en', () => B.itemMetaText(1, 5)), '1 unit type · combat value 5');
  assert.equal(inLang('en', () => B.takenText('b')), 'In Force A');
  assert.equal(B.sideCountText(41, 50), '41 / 120 birlik · birlik türü 50 / 1800');
  assert.equal(B.sideValueText(1234), 'Kabaca güç 1.234'); // SPEC-v49 S-10
  assert.deepEqual(B.pinFirst(['x', 'y', 'z'], 'z'), ['z', 'x', 'y']);
  assert.deepEqual(B.pinFirst(['x', 'y'], 'q'), ['x', 'y'], 'yoksa aynen');
  const items = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
  assert.deepEqual(B.focusFirst(items, 'c').map((x) => x.id), ['c', 'a', 'b']);
  assert.equal(B.focusFirst(items, null), items);
  // metinde teknik "satir" sozcugu kalmadi (catisma penceresi ve vurus)
  const src = read('public/js/battle.js');
  assert.doesNotMatch(src, /t\('\{n\} satır/);
  assert.doesNotMatch(src, /'Diğer kuvvette'/);
});

test('saf: Simule et neden kapali (iki kuvvet, iliski onayi); hazirsa bos', () => {
  setWorld({ relations: {} });
  const st = B.newBattleState({});
  assert.equal(B.battleBlocker(st), 'Her iki kuvvette en az bir birlik seçin.');
  st.a.add('a1');
  assert.equal(B.battleBlocker(st), 'Kuvvet B\'de en az bir birlik seçin.');
  st.a.clear(); st.b.add('r1');
  assert.equal(B.battleBlocker(st), 'Kuvvet A\'da en az bir birlik seçin.');
  st.a.add('a1');
  assert.match(B.battleBlocker(st), /Taraflar düşman değil/);
  st.force = true;
  assert.equal(B.battleBlocker(st), '');
});

test('pencere: secili birlikten acilinca A\'da isaretli ve en ustte; B\'de sonuk ve "Kuvvet A\'da"; neden dugmenin yaninda; sutunda secilen deger', async () => {
  setWorld({ relations: HOSTILE, items: flat() });
  B.openBattleDialog({ itemId: 'u2' });
  await wait(20);
  const box = modalBox();
  assert.ok(box, 'pencere acildi');
  const [colA, colB] = box.querySelectorAll('section.bat-col');
  const firstA = colA.querySelectorAll('label.bat-item')[0];
  assert.equal(firstA.querySelector('.bat-item-name').textContent, 'Alfa 2', 'odak birlik A\'da en ustte');
  assert.equal(firstA.querySelector('input').checked, true);
  assert.match(firstA.querySelector('.bat-item-meta').textContent, /^1 birlik türü · savaş değeri /);
  // B sutununda ayni birlik: sonuk, secilemez, yazili
  const inB = colB.querySelectorAll('label.bat-item').find((n) => n.querySelector('.bat-item-name').textContent === 'Alfa 2');
  assert.ok(inB, 'B sutununda da listelenir');
  assert.ok(inB.classList.contains('bat-taken'));
  assert.equal(inB.querySelector('input').disabled, true);
  assert.equal(inB.querySelector('.bat-taken-chip').textContent, 'Kuvvet A\'da');
  assert.match(inB.title, /^Kuvvet A'da: bu kuvvette seçilemez$/);
  // Simule et kapali, nedeni yaninda; s13 ve s29'un sectigi dugme adi degismedi
  const sim = box.querySelector('.modal-foot .btn.primary');
  assert.equal(sim.textContent, 'Simüle et');
  assert.equal(sim.disabled, true);
  const why = box.querySelector('.modal-foot .bat-sim-why');
  assert.equal(why.hidden, false);
  assert.equal(why.textContent, 'Kuvvet B\'de en az bir birlik seçin.');
  // sutun basliginda secilen deger; B bos
  const [vA, vB] = box.querySelectorAll('.bat-col-value');
  assert.equal(vA.hidden, false);
  assert.match(vA.querySelector('.bat-col-value-num').textContent, /^Kabaca güç [\d.]+$/);
  assert.equal(vB.hidden, true);
  // B'de dusman birligi secilince neden kalkar, dugme acilir; iki sutunda deger ve cubuk
  const r1 = colB.querySelectorAll('label.bat-item').find((n) => n.querySelector('.bat-item-name').textContent === 'Kızıl 1');
  const rb = r1.querySelector('input');
  rb.checked = true;
  fire(rb, 'change');
  await wait(5);
  assert.equal(sim.disabled, false);
  assert.equal(why.hidden, true);
  assert.equal(vB.hidden, false);
  assert.match(vA.querySelector('.bat-col-bar-fill').style.width, /^\d+%$/);
  assert.equal(colB.querySelector('.bat-col-count').textContent.startsWith('1 /'), true, 's29 sayac bicimi korunur');
  fire(box.querySelector('.modal-foot .btn'), 'click');
  await wait(5);
  modalRoot.replaceChildren();
});

test('vurus penceresi: nedeni de dugmenin yaninda (govdedeki ayri satir kalkti)', async () => {
  setWorld({ relations: HOSTILE });
  B.openStrikeDialog({});
  await wait(20);
  const box = modalBox();
  const why = box && box.querySelector('.modal-foot .bat-sim-why');
  assert.ok(why, 'neden satiri');
  assert.equal(why.hidden, false);
  assert.ok(why.textContent.length > 3);
  assert.equal(box.querySelector('.modal-foot .btn.primary').disabled, true);
  fire(box.querySelector('.modal-foot .btn'), 'click');
  await wait(5);
  modalRoot.replaceChildren();
});

// ================================================================ Baslangic karti

test('saf: gorev durumu komitenin ham durumundan cikar; gorunurluk kurali (SPEC-v46 AR-13)', () => {
  assert.deepEqual(SC.startTaskState({}), { parties: false, countries: false, date: false, units: false });
  assert.deepEqual(SC.startTaskState({
    profiles: [{ role: 'admin' }, { role: 'delegate' }], govs: { LBN: {} }, session: { settings: { gameDate: '1982-06-01' } }, items: [{ type: 'marker', forces: [{ count: 3 }] }],
  }), { parties: true, countries: true, date: true, units: true });
  assert.equal(SC.startTaskState({ factions: [{}] }).parties, true, 'girissiz ordu da taraftir');
  assert.equal(SC.startTaskState({ items: [{ type: 'marker' }, { type: 'marker', forces: [{ count: 0 }] }] }).units, false, 'birligi olmayan ikon sayilmaz');
  const base = { admin: true, viewing: false, presenting: false, previewing: false, closed: false, firstRunCard: false };
  assert.equal(SC.startCardShown(base), true);
  for (const k of ['viewing', 'presenting', 'previewing', 'closed', 'firstRunCard']) assert.equal(SC.startCardShown({ ...base, [k]: true }), false, k);
  assert.equal(SC.startCardShown({ ...base, admin: false }), false, 'delege');
  const texts = SC.startTasks({}).flatMap((x) => [x.title, x.text, x.action]).join(' ');
  assert.doesNotMatch(texts, /\btur\b|\bround\b/i);
});

test('kart: agacin onunde; tamamlanan isaretli, siradaki yazili ve dugmeli; kapatilinca yerel ayarda kalir', async () => {
  setWorld({ session: { id: 's_k3', rev: 1, name: 'Deneme', settings: { gameDate: '1982-06-01' } }, govs: { LBN: { id: 'LBN' } }, items: [] });
  SC.renderStartCard();
  const card = startCard();
  assert.ok(card, 'kart kuruldu');
  assert.equal(card.nextSibling, treeHost, 'Komutanliklar bolumunun onunde');
  assert.equal(card.hidden, false);
  const tasks = card.querySelectorAll('li.st-task');
  assert.deepEqual(tasks.map((n) => n.dataset.task), ['parties', 'countries', 'date', 'units']);
  assert.ok(tasks[0].classList.contains('done'));
  assert.match(tasks[0].textContent, /tamamlandı/);
  assert.ok(tasks[3].classList.contains('next'));
  assert.ok(field(card, 'start.units'), 'siradaki isin dugmesi');
  assert.equal(field(card, 'start.date'), null, 'yalniz siradaki dugmeli');
  assert.match(card.querySelector('.st-kicker').textContent, /3\/4/);
  assert.doesNotMatch(card.textContent, /null|undefined/, 'bos dugum metni yok');
  const close = field(card, 'start.close');
  assert.ok(close.getAttribute('aria-label') && close.title, 'yazisiz dugmenin adi var');
  fire(close, 'click');
  assert.equal(card.hidden, true);
  assert.equal(localStorage.getItem(SC.LS_START_TASKS), '1');
  SC.renderStartCard();
  assert.equal(card.hidden, true, 'kapali kalir');
});

test('kart: delegede, taraf gozuyle bakarken ve ilk acilis karti varken yok', async () => {
  setWorld({ me: BLUE });
  SC.renderStartCard();
  assert.equal(startCard().hidden, true, 'delege');
  setWorld();
  store.setViewAs(BLUE.id);
  SC.renderStartCard();
  assert.equal(startCard().hidden, true, 'gozuyle bak');
  store.setViewAs(null);
  const first = document.createElement('section');
  first.id = 'start-card';
  dom.body.append(first);
  SC.renderStartCard();
  assert.equal(startCard().hidden, true, 'bos oturumun ilk karti once');
  first.remove();
  SC.renderStartCard();
  assert.equal(startCard().hidden, false);
});

// ================================================================ Komutanliklar tanitimi

test('Komutanliklar tanitimi kapatilabilir; ilk kapatistan sonra gizli kalir, "Komutanlik koy" durur', () => {
  setWorld({ me: ADMIN, items: [mk('a1', 14, { forces: [{ typeId: 't_inf', count: 10 }] })] });
  localStorage.setItem(SC.LS_START_TASKS, '1'); // Baslangic karti kapali: tanitim kendi yerinde
  SC.renderStartCard();
  T.drawTreeNow();
  assert.ok(treeHost.querySelector('.cmd-intro'), 'tanitim');
  const x = field(treeHost, 'tree.introClose');
  assert.ok(x.getAttribute('aria-label'));
  fire(x, 'click');
  assert.equal(localStorage.getItem(T.LS_INTRO), '1');
  assert.equal(field(treeHost, 'tree.toggle').getAttribute('aria-expanded'), 'false', 'bolum kapandi');
  fire(field(treeHost, 'tree.toggle'), 'click');
  assert.equal(treeHost.querySelector('.cmd-intro'), null, 'yeniden acilinca tanitim yok');
  assert.ok(field(treeHost, 'tree.place'), 'Komutanlik koy kalir (s28)');
});

// ================================================================ Taraflar ve Savas

test('eslestirme seridi tek cumle: ne gorundugu ve eslestirince ne olacagi', () => {
  const m = (rows, signIns, armies) => ({ rows, signIns, armies });
  assert.equal(PM.matchBannerText(m([{ profileId: 'p' }], [{}], 1)), '1 taraf iki ayrı kartta görünüyor: eşleştirin, girişi ve ordusu tek kartta toplansın.');
  assert.equal(PM.matchBannerText(m([{ profileId: '' }], [{}, {}], 3)), '3 ordunun girişi yok, 2 girişin ordusu yok: eşleştirince her taraf tek kartta toplanır.');
  assert.match(PM.matchBannerText(m([], [{}], 0)), /^1 giriş hiçbir orduya bağlı değil: eşleştirin/);
  assert.equal(inLang('en', () => PM.matchBannerText(m([{ profileId: 'p' }, { profileId: 'q' }], [{}, {}], 2))), '2 parties show up as two cards: match them to put each sign-in and army on one card.');
});

test('Bilanco basligi kapaliyken de ne oldugunu soyler; sayilar varken taraf, kayip ve catisma', () => {
  assert.equal(WT.tallySumText(null), 'Uygulanan çatışmalardaki kayıplar');
  assert.equal(WT.tallySumText({ counted: 2, rows: [{}, {}], totals: { personnel: 34, vehicles: 0 } }), '2 tarafın kayıpları: 34 kişi · 2 çatışma');
  assert.equal(inLang('en', () => WT.tallySumText({ counted: 1, rows: [{}], totals: { personnel: 5, vehicles: 1 } })), 'Losses of 1 party: 5 people, 1 vehicle · 1 battle');
});

test('Savas sekmesi: ad ve renk satiri yok, Taraflar\'a goturen yazili bag; "Uzaktan vur" yazili', async () => {
  const pane = document.createElement('div');
  pane.id = 'panel-war';
  dom.body.append(pane);
  setWorld({ relations: HOSTILE });
  const W = await import('../../public/js/panels/war.js');
  W.initWarPanel();
  await wait(10);
  for (const f of ['f_blue', 'f_red']) assert.equal(field(pane, `f.${f}.name`), null, 'ad kutusu Taraflar sekmesinde');
  assert.equal(pane.querySelector('.war-swatch'), null, 'renk dugmesi yok');
  assert.deepEqual(pane.querySelectorAll('.war-faction-name').map((n) => n.textContent), ['Mavi', 'Kızıl']);
  assert.match(pane.querySelector('.war-armies-sum').textContent, /Girişler ve esirler/);
  const strike = pane.querySelector('.war-strike-btn');
  assert.equal(strike.querySelector('.war-strike-label').textContent, 'Uzaktan vur', 'yazili dugme');
  assert.equal(strike.getAttribute('aria-label'), 'Uzaktan vur', 'duman adi degismedi (s21, s22)');
  const seen = [];
  const off = store.on('openLeftTab', (k) => seen.push(k));
  fire(field(pane, 'act.toParties'), 'click');
  off();
  assert.deepEqual(seen, ['profiles']);
  assert.equal(pane.querySelectorAll('[data-field="act.addFaction"]').length, 0, 'iki tarafli Savas sekmesinde ikinci "Taraf ekle" yok');
  pane.remove();
});

// ================================================================ ust cubuk ve telefon stilleri

test('ust cubuk: kod yongasi yok, kod Davet penceresinde kopyalanir; telefonda goz ve bos sunum yongasi gizli, goz hesap menusunde', () => {
  const top = read('public/js/main-topbar.js');
  assert.doesNotMatch(top, /tb-code/);
  assert.match(top, /export function openViewAsMenu\(anchor\) \{/);
  assert.match(top, /btn\.addEventListener\('click', \(\) => openViewAsMenu\(btn\)\);/);
  assert.match(top, /dataset: \{ field: 'invite\.copyCode' \}/);
  const acc = read('public/js/main-account.js');
  assert.match(acc, /tiny && admin && !store\.isPresenting\(\) && \{\n\s+label: t\('Taraf gözüyle bak…', 'View as a party…'\), icon: 'eye',/);
  assert.match(acc, /m\.openViewAsMenu\(btn\)/);
  const shell = read('public/css/shell.css');
  assert.match(shell, /@media \(max-width: 560px\) \{\n\s+#viewas-container \.viewas-btn:not\(\.on\), #present-remote \.pr-chip\.pr-none \{ display: none; \}/);
  // bildirim telefonda kisa: kisa metin tek satir, eylem sagda; uzun metin kesilmez, en cok uc satir (2B inceleme,
  // ayrintili denetim v36-genel-duzeltme.test.js)
  assert.match(shell, /\.toast:not\(\.error\) \{ display: flex; flex-wrap: wrap; align-items: center;/);
  // durum yongalari telefonda tek satir kayar (yalniz CSS)
  const sec = read('public/css/sections.css');
  assert.match(sec, /@media \(max-width: 720px\) \{\n\s+#right-panel \.insp-status-sec \.insp-chipset \{ display: flex; flex-wrap: nowrap; overflow-x: auto;/);
});

test('yeni metinlerde uzun tire, "tur" ve "faction" yok; her t( iki dilli', () => {
  for (const rel of ['public/js/panels/start-card.js', 'test/v36-genel-arayuz.test.js']) {
    const src = read(rel);
    assert.equal(/\u2014/.test(src), false, rel);
  }
  const src = read('public/js/panels/start-card.js');
  // her t( cagrisinda ilk dizgiden sonra ikinci arguman gelir (satir kirilabilir)
  const calls = [...src.matchAll(/\bt\('((?:[^'\\]|\\.)*)'(\s*,)?/g)];
  assert.ok(calls.length >= 10);
  for (const c of calls) assert.ok(c[2] !== undefined, `iki dilli: ${c[1]}`);
  const strings = [...src.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]).join(' ');
  assert.doesNotMatch(strings, /\btur\b|\bround\b|faction/i);
});
