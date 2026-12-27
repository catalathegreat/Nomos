// Nomos: kurgusal Model BM kriz haritasi. SPEC-v35 4.1, 4.2, 4.4: hukumet karti arayuzu (yan panel ozeti ve kart penceresi)
// GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi).
// Ekonomi rakamlari komitenin kendi senaryosudur; gercek ulke verisi yok. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const GC = await import('../../public/js/panels/gov-card.js');
const M = await import('../../public/js/gov-model.js');
const PK = await import('../../public/js/pick.js');
const CA = await import('../../public/js/command-actions.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

PK.initPick(ctx());
CA.initCommandActions(ctx());
GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika', NAM: 'Namibya' }[c] || c), choices: () => [{ code: 'ZAF', name: 'Güney Afrika' }, { code: 'NAM', name: 'Namibya' }] });

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null; // null: Kriz Masasi; yoksa delege
let L = '';
let A = null;
let B = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const ops = () => net.sent.filter((x) => x.kind.startsWith('gov:') || x.kind === 'item:create');
const gov = () => (S.govs || {}).BWA || null;
const h = {
  readRow: (text, v) => { const n = new FakeEl('div'); n.className = 'insp-field ro'; n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  fieldRow: (text, node) => { const n = new FakeEl('div'); n.append(text, ': ', node); return n; },
};
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const typeIn = (f, text) => { const n = inDialog(f); assert.ok(n, f); n.value = text; fire(n, 'input'); return n; };
const enter = (n) => fire(n, 'keydown', { key: 'Enter' });
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
// SPEC-v39 Asama 4 (bilincli degisiklik): "Tüm veriler"de sayi kutusu yalniz kaleme basinca acilir; Enter ya da kutudan cikmak yazar
const penOpen = (f) => { const b = f.replace(/^gov\./, 'gov.edit.'); if (!inDialog(f)) click(inDialog(b)); const n = inDialog(f); assert.ok(n, f); return n; };
const leaveBox = (n) => { const ed = n.closest('.gov-exact'); n.blur(); fire(ed, 'focusout', { relatedTarget: null }); };
const put = (f, text) => { const n = penOpen(f); n.value = text; fire(n, 'input'); return n; };
const tabKeys = () => box().querySelectorAll('[role="tab"]').map((n) => n.dataset.tab);
// SPEC-v37 3.2: Durum ekraninin "Tüm veriler" baglantilari (eski sekmeler)
const allLinks = () => box().querySelectorAll('.gov-all-link').map((n) => n.dataset.field.slice(8));
const closeAll = async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); };

beforeEach(async () => {
  await closeAll();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  B = act('party:create', { name: 'Guney', color: '#7c2d12', account: { username: 'uguney', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  store.activeLayerId = L;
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

test('4.1: kart yokken Kriz Masasi "Ülke durumunu oluştur"; pencere acilir, alan yazinca bolum basina tek gov:update; kart dogar', async () => {
  const sec = GC.govSection('BWA', h);
  assert.ok(sec, 'masada bolum var');
  assert.match(sec.textContent, /Ülke durumunu oluştur/);
  assert.doesNotMatch(sec.textContent, /yalnız Kriz Masası/, 'SPEC-v37 1.1: kart herkese acik dogar');
  assert.equal(GC.govSection('TR-34', h), null, 'il kodunda hukumet karti yok');
  click(field(sec, 'gov.create'));
  const dlg = box().querySelector('.modal');
  assert.ok(dlg.classList.contains('gov-modal') && dlg.classList.contains('wide'), 'genis pencere');
  assert.equal(dlg.getAttribute('role'), 'dialog');
  // SPEC-v38 kisim 2.2 (eski SPEC-v37 3.2 "Hizli baslangic" formu): kart yokken Durum ekraninda uc hazir profil karti, altinda
  // "Boş başla" ve "Excel'den al"; sekme seridi yok
  assert.equal(tabKeys().length, 0, 'ilk ekran Durum: sekme seridi yok');
  assert.match(box().textContent, /Bu ülke nasıl başlasın\?/);
  for (const f of ['gov.profile.rich', 'gov.profile.middle', 'gov.profile.fragile', 'gov.blank', 'gov.import']) assert.ok(inDialog(f), f);
  assert.equal(box().querySelector('.modal-head h3').textContent, 'Ülke durumu');
  assert.equal(box().querySelector('.gov-head-name').textContent, 'Botsvana');
  GD.selectTab('econ');
  assert.equal(box().querySelector('.modal-head h3').textContent, 'Ülke durumu: Botsvana', 'Tüm veriler: pencere basliginda ad');
  // ayni bolumde iki alan: 600 ms beklemeden Enter ile tek yazim
  // SPEC-v39 2.4.1, 7.3 (bilincli degisiklik): eski metin alani (Yerli / yabanci sahiplik) yeni kartta kutu olarak dogmaz; yerine
  // sayi kardesi (yabanci pay) hazir ciplerle gelir
  leaveBox(put('gov.econ.gdp', '1.200.000'));
  const infl = put('gov.econ.inflation', '12,5');
  assert.equal(inDialog('gov.econ.ownership'), null, 'eski metin kutusu yok');
  assert.ok(inDialog('gov.preset.econ.foreignOwnership.0'), 'sayi kardesinin hazir cipi');
  assert.equal(ops().length, 0, 'yazim beklemede');
  enter(infl);
  await wait(5);
  assert.deepEqual(ops(), [{ kind: 'gov:update', id: 'BWA', set: { 'econ.gdp': 1200000, 'econ.inflation': 12.5 } }]); // SPEC-v40 BR-01: yalniz degisen alan gider
  assert.deepEqual(gov().econ, { gdp: 1200000, inflation: 12.5 });
  // para birimi kendi alanidir. SPEC-v39 7.5 (bilincli degisiklik, SPEC 15): "gov.currency" artik seciciyi acan dugmedir; listede
  // olmayan ad secicinin serbest ad yolundan (gov.currency.custom) ayni { currency: 'Pula' } yamasini uretir
  await GD.govDialogReady();
  click(inDialog('gov.currency'));
  await wait(20);
  typeIn('gov.currency.search', 'Pula');
  click(inDialog('gov.currency.custom'));
  await wait(20);
  assert.deepEqual(ops().at(-1), { kind: 'gov:update', id: 'BWA', patch: { currency: 'Pula' } });
  // SPEC-v39 3.3 (bilincli degisiklik): kutu yalniz sayi alir; "8-12%" saklanmaz, altinda "Yalnız sayı" yazar (eski kayittaki metin
  // deger yuklenir ve rozetle cevrilir: test/v39-birim.test.js; Excel yolu metni bugunku gibi alir: v35-xlsx)
  const g = put('gov.econ.gdpGrowth', '8-12%');
  assert.equal(g.getAttribute('aria-invalid'), 'true');
  assert.match(g.closest('.gov-unitrow').querySelector('.gov-err').textContent, /^Yalnız sayı/);
  enter(g);
  await wait(5);
  assert.equal(gov().econ.gdpGrowth, undefined, 'metin yazilmadi');
  fire(g, 'keydown', { key: 'Escape' });
  // yan panel: manset kadranlari (SPEC-v37 3.8), "Ülke durumunu aç", birim; metin olarak saklanan buyume okla yazilmaz
  const card = GC.govSection('BWA', h);
  assert.ok(card.classList.contains('gov-card') && card.tagName === 'DETAILS');
  assert.match(card.querySelector('[data-stat="gdp"]').getAttribute('aria-label'), /GSYİH: 1,2\sMn Pula/);
  assert.equal(card.querySelector('[data-stat="gdp"]').querySelector('.gov-dial-sub'), null, 'metin buyume: ok yok');
  assert.match(card.querySelector('[data-stat="inflation"]').textContent, /%12,5/);
  assert.match(field(card, 'gov.open').textContent, /^Ülke durumunu aç$/);
});

test('4.2: derece alti dugmeli grup (aria-pressed, Tüm veriler icinde notr doluluk); yeniden basmak siler', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  sync();
  GD.openGovDialog('BWA', { tab: 'welfare' });
  const group = inDialog('gov.welfare.stability');
  assert.equal(group.getAttribute('role'), 'group');
  assert.ok(group.getAttribute('aria-labelledby'));
  assert.equal(group.querySelectorAll('button').length, 6);
  click(inDialog('gov.welfare.stability.moderate'));
  const now = inDialog('gov.welfare.stability');
  assert.deepEqual(now.querySelectorAll('button').map((b) => b.getAttribute('aria-pressed')), ['false', 'false', 'false', 'true', 'false', 'false']);
  assert.deepEqual(now.querySelectorAll('button').map((b) => b.classList.contains('fill')), [true, true, true, true, false, false], 'secili dereceye kadar dolu');
  // ayni bolumde ikinci derece: tek yazim
  click(inDialog('gov.welfare.corruption.high'));
  await wait(700);
  assert.deepEqual(ops(), [{ kind: 'gov:update', id: 'BWA', set: { 'welfare.stability': 'moderate', 'welfare.corruption': 'high' } }]);
  const sec = GC.govSection('BWA', h);
  // SPEC-v37 3.3: istikrar kadraninda alti bolmeli olcer yone gore renkli (Orta: dikkat); yuksek yolsuzluk uyari
  const meter = sec.querySelector('.gov-m6');
  assert.equal(meter.dataset.level, 'moderate');
  assert.match(meter.getAttribute('aria-label'), /İstikrar: Orta \(6 dereceden 4\.\)/);
  assert.equal(meter.querySelectorAll('i.on').length, 4);
  assert.ok(meter.classList.contains('tone-warn'));
  // uyari derecenin kendi adini yazar ("çok yüksek" yalniz gercekten Cok yuksek iken); agirlik yazisi rozette ayri (v37 D19)
  assert.equal(field(sec, 'gov.alert.welfare.corruption').querySelector('.gov-alert-text').textContent, 'Yolsuzluk: Yüksek');
  assert.equal(field(sec, 'gov.alert.welfare.corruption').querySelector('.gov-tone').textContent, 'risk');
  click(inDialog('gov.welfare.stability.moderate'));
  click(inDialog('gov.welfare.corruption.high'));
  await wait(700);
  assert.deepEqual(ops().at(-1), { kind: 'gov:update', id: 'BWA', set: { 'welfare.stability': null, 'welfare.corruption': null } });
  assert.equal(gov().welfare, undefined);
});

test('4.2: listeler satir ekle / sil / yukari-asagi; bos satir gitmez; iliski ulke secici ve serbest ad', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  sync();
  GD.openGovDialog('BWA', { tab: 'cabinet' });
  click(inDialog('gov.cabinet.add'));
  assert.ok(inDialog('gov.cabinet.0.role'), 'yeni satir');
  await wait(700);
  assert.equal(ops().length, 0, 'bos satir gonderilmez');
  typeIn('gov.cabinet.0.role', 'Maliye Bakanı');
  typeIn('gov.cabinet.0.name', 'A. Moyo');
  click(inDialog('gov.cabinet.add'));
  typeIn('gov.cabinet.1.role', 'Dışişleri Bakanı');
  enter(inDialog('gov.cabinet.1.role'));
  await wait(5);
  assert.deepEqual(gov().cabinet, [{ role: 'Maliye Bakanı', name: 'A. Moyo' }, { role: 'Dışişleri Bakanı', name: '' }]);
  click(inDialog('gov.cabinet.1.up'));
  await wait(700);
  assert.deepEqual(gov().cabinet.map((r) => r.role), ['Dışişleri Bakanı', 'Maliye Bakanı']);
  assert.equal(inDialog('gov.cabinet.0.up').disabled, true, 'ilk satir yukari gitmez');
  click(inDialog('gov.cabinet.0.remove'));
  await wait(700);
  assert.deepEqual(gov().cabinet, [{ role: 'Maliye Bakanı', name: 'A. Moyo' }]);
  // dis iliski: adi tam yazilan ulke baglanir, baska ad serbest kalir; 0-10 kaydirici
  GD.selectTab('relations');
  click(inDialog('gov.relations.add'));
  typeIn('gov.relations.0.name', 'Güney Afrika');
  const range = inDialog('gov.relations.0.score');
  assert.equal(range.getAttribute('type'), 'range');
  range.value = '8';
  fire(range, 'change');
  click(inDialog('gov.relations.add'));
  typeIn('gov.relations.1.name', 'Kurgusal Birlik');
  await wait(700);
  assert.deepEqual(gov().relations, [{ name: 'Güney Afrika', score: 8, code: 'ZAF' }, { name: 'Kurgusal Birlik', score: 5 }]);
  assert.ok(box().querySelector('datalist#gov-owner-list'), 'ulke listesi');
  // guvenlik kurumu: derece sutunlari (ucuncu sutunun anahtari nesneden okunur). SPEC-v39 7.3 (bilincli degisiklik): select yerine
  // alti bolmeli cubuk (data-field "gov.security.<i>.<sutun>.<derece>")
  GD.selectTab('security');
  click(inDialog('gov.security.add'));
  typeIn('gov.security.0.name', 'Polis');
  const third = M.SECURITY_LEVEL_KEYS[2];
  assert.equal(inDialog(`gov.security.0.${third}`).querySelectorAll('button').length, 6, 'alti bolme');
  click(inDialog(`gov.security.0.${third}.low`));
  assert.equal(inDialog(`gov.security.0.${third}.low`).getAttribute('aria-pressed'), 'true');
  await wait(700);
  assert.deepEqual(gov().security, [{ name: 'Polis', [third]: 'low' }]);
  // komitenin kendi satiri: her alan bolumunun sonunda
  GD.selectTab('econ');
  click(inDialog('gov.extra.econ.add'));
  typeIn('gov.extra.econ.0.label', 'Elmas ihracatı');
  typeIn('gov.extra.econ.0.value', '%70');
  await wait(700);
  assert.deepEqual(gov().extra, { econ: [{ label: 'Elmas ihracatı', value: '%70' }] });
});

test('4.1: "Gelir ve giderleri isle" dogru op; tarih yokken pasif ve nedenli; bekleyen ve aylik net', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 1000 }, currency: 'Pula' } });
  sync();
  let sec = GC.govSection('BWA', h);
  let btn = field(sec, 'gov.settle');
  assert.equal(btn.disabled, true, 'oyun tarihi yok');
  assert.match(sec.textContent, /Oyun tarihi yok/);
  assert.equal(btn.getAttribute('aria-describedby'), sec.querySelector('.gov-reason').id);
  act('session:update', { patch: { settings: { gameDate: '2027-01-31' } } });
  act('item:create', { item: { type: 'marker', layerId: L, title: 'Jwaneng', icon: { key: 'zm:mine_site' }, geometry: { type: 'Point', coordinates: [24.7, -24.6] }, economy: { kind: 'mine', owner: 'BWA', income: 3100, upkeep: 100 } } });
  // SPEC-v36 5 (bilincli degisiklik): tarih girilince kart kendiliginden baslar, dugme pasif
  assert.equal(gov().settledThrough, '2027-01-31');
  sync();
  assert.equal(field(GC.govSection('BWA', h), 'gov.settle').disabled, true, 'tarihle baslatildi');
  // eski kayittan gelen baslamamis kart: elle "Bugunden baslat" yedek olarak kalir
  { const { settledThrough: _x, ...rest } = S.govs.BWA; S.govs.BWA = rest; } // eslint-disable-line no-unused-vars
  sync();
  sec = GC.govSection('BWA', h);
  btn = field(sec, 'gov.settle');
  assert.equal(btn.disabled, false);
  assert.match(btn.textContent, /Bugünden başlat/);
  assert.match(sec.querySelector('[data-stat="budget"]').querySelector('.gov-dial-sub').textContent, /ayda \+3\.000 Pula/);
  click(btn);
  await wait(5);
  assert.deepEqual(ops().at(-1), { kind: 'gov:settle', ids: ['BWA'], through: '2027-01-31' });
  assert.equal(gov().settledThrough, '2027-01-31');
  sec = GC.govSection('BWA', h);
  assert.equal(field(sec, 'gov.settle').disabled, true, 'bugune kadar islendi');
  // bekleyen tutar (tarihle isleme atlanirsa, or. 3660 gun siniri) ve elle isleme yedek olarak kalir
  S.settings = { ...S.settings, gameDate: '2027-02-28' };
  sync();
  sec = GC.govSection('BWA', h);
  assert.match(sec.textContent, /Bekleyen: \+3\.000 Pula \(28 gün, 31\/01\/2027 sonrası\)/);
  click(field(sec, 'gov.settle'));
  await wait(5);
  assert.deepEqual(ops().at(-1), { kind: 'gov:settle', ids: ['BWA'], through: '2027-02-28' });
  assert.equal(gov().econ.budget, 4000, 'tam bir takvim ayi: tam aylik net');
  // pencerede kasa hareketleri ve tesis listesi
  GD.openGovDialog('BWA', { tab: 'treasury' });
  const text = box().textContent;
  assert.match(text, /Gelir ve giderler \(28 gün\)/);
  assert.match(text, /Jwaneng/);
  assert.ok(inDialog(`gov.facility.${S.items.find((i) => i.title === 'Jwaneng').id}.show`), 'Haritada goster');
});

test('4.2: Kasaya ekle / cikar (gov:ledger); taban gelir; yeni tesis koy (haritaya tik, economy sahibi bu kart)', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { econ: { budget: 500 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'treasury' });
  click(inDialog('gov.ledgerAdd'));
  // SPEC-v36 6.4: pozitif tutar, "Ekle" ve "Cikar" iki dugme
  const amount = field(modalBox(), 'gov.ledger.amount');
  amount.value = '250';
  field(modalBox(), 'gov.ledger.note').value = 'Acil yardım';
  click(modalBox().querySelectorAll('.modal-foot button').find((b) => b.textContent === 'Çıkar'));
  await wait(10);
  assert.deepEqual(ops().at(-1), { kind: 'gov:ledger', id: 'BWA', amount: -250, note: 'Acil yardım' });
  assert.equal(gov().econ.budget, 250);
  assert.match(box().textContent, /Acil yardım/);
  const base = put('gov.baseIncome', '1.500');
  enter(base);
  await wait(5);
  assert.equal(gov().baseIncome, 1500);
  const bad = put('gov.baseExpense', '-3');
  assert.equal(bad.getAttribute('aria-invalid'), 'true', 'negatif taban gider reddedilir');
  const kind = inDialog('gov.place.kind');
  kind.value = 'oil';
  fire(kind, 'change');
  click(inDialog('gov.place'));
  await wait(5);
  assert.equal(GD.govDialogOwner(), '', 'pencere kapanir, harita acilir');
  assert.equal(store.pick && store.pick.mode, 'place');
  store.emit('pick:map', { latlng: { lat: -21.5, lng: 23.25 } });
  await wait(10);
  const made = ops().at(-1);
  assert.equal(made.kind, 'item:create');
  assert.deepEqual(made.item.economy, { kind: 'oil', owner: 'BWA', income: 150, effects: [{ section: 'welfare', key: 'energyProduction', amount: 1 }] }, 'SPEC-v36: turun hazir etkisiyle; SPEC-v42 3.4: Orta tutar (taban gelirin %10u)');
  assert.equal(made.item.icon.key, 'zm:oil_field');
  assert.equal(store.pick, null, 'kip kapandi');
  assert.ok(S.items.some((i) => i.economy && i.economy.owner === 'BWA' && i.economy.kind === 'oil'));
  // komutanlik koyma kipi ayni anahtarla calismaya devam eder (spec.gov olmayan istek placeMode'a gider)
  assert.equal(typeof CA.placeMode.text, 'function');
});

test('4.1, 4.2, SPEC-v37 1.1, 3.7: delege salt okunur ozet ve Durum ekrani; gizli bolum hic cikmaz; delegasyon tamamini gorur', async () => {
  act('gov:update', {
    id: 'BWA', patch: {
      currency: 'Pula', econ: { budget: 9000, gdp: 20000000 }, welfare: { stability: 'high' }, cabinet: [{ role: 'Başkan', name: 'K. M.' }],
      secret: ['cabinet', 'econ'],
    },
  });
  viewer = A.profile.id;
  sync();
  let sec = GC.govSection('BWA', h);
  assert.ok(sec, 'acik kart: bolum var');
  assert.equal(field(sec, 'gov.settle'), null, 'delege isleyemez');
  assert.equal(field(sec, 'gov.create'), null);
  assert.doesNotMatch(sec.textContent, /9\.000|Pula 9/, 'gizli ekonomi yok');
  assert.match(field(sec, 'gov.open').textContent, /^Ülke durumunu aç$/);
  click(field(sec, 'gov.open'));
  assert.equal(tabKeys().length, 0, 'ilk ekran Durum');
  assert.deepEqual(allLinks(), ['welfare'], 'gizli ve bos bolumlerin baglantisi yok');
  assert.equal(box().querySelectorAll('[data-wkey]').length, 0, 'yazi kutusu yok');
  assert.equal(box().querySelectorAll('input, textarea, select').length, 0, 'denetim yok');
  assert.equal(box().querySelectorAll('.gov-step').length, 0, 'adimlayici yok');
  GD.selectTab('welfare');
  assert.deepEqual(tabKeys(), ['welfare']);
  assert.match(box().textContent, /Genel istikrar/);
  assert.equal(inDialog('gov.welfare.stability'), null, 'derece dugmesi yok');
  await closeAll();
  // delegasyon: kartin tamami
  viewer = null;
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [B.profile.id], groups: [] } } });
  viewer = B.profile.id;
  sync();
  sec = GC.govSection('BWA', h);
  assert.match(sec.querySelector('[data-stat="budget"]').getAttribute('aria-label'), /9\.000 Pula/);
  GD.openGovDialog('BWA');
  assert.deepEqual(allLinks(), ['econ', 'welfare', 'politics'], 'SPEC-v36 6.4: kabine Siyaset sekmesinde');
  assert.match(box().querySelector('.gov-head-del').textContent, /^Sizin delegasyonunuz$/);
  GD.selectTab('cabinet');
  assert.match(box().textContent, /Başkan/);
  assert.equal(box().querySelectorAll('.gov-row').filter((n) => n.getAttribute('aria-label')).length, 0, 'SPEC-v37 3.7: "1. satır" yok');
});

test('SPEC-v37 1.1, 1.4: kart yoksa delegeye bos durum, pencere acilmaz; kart dogunca delege salt okunur gorur (Gozuyle bak dahil)', async () => {
  viewer = A.profile.id;
  sync();
  const empty = GC.govSection('BWA', h);
  assert.ok(empty, 'bos durum bolumu');
  assert.match(empty.textContent, /Kriz Masası bu ülke için henüz durum girmedi\./);
  assert.equal(empty.querySelectorAll('button').length, 0, 'delege olusturamaz');
  assert.equal(GC.govSig('BWA'), 'bos');
  assert.equal(await GD.openGovDialog('BWA'), null);
  assert.equal(modalRoot.children.length, 0);
  viewer = null;
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } } }); // SPEC-v37 1.1: herkese acik doger
  viewer = A.profile.id;
  sync();
  const sec = GC.govSection('BWA', h);
  assert.ok(sec && sec.tagName === 'DETAILS', 'delege karti gorur');
  assert.equal(field(sec, 'gov.settle'), null);
  // Gozuyle bak: Kriz Masasi delege gozuyle salt okunur gorur
  viewer = null;
  sync();
  store.setViewAs(A.profile.id);
  const eye = GC.govSection('BWA', h);
  assert.ok(eye && eye.tagName === 'DETAILS', 'delegenin gozunde de kart var');
  assert.equal(field(eye, 'gov.settle'), null);
  store.setViewAs(null);
  assert.ok(field(GC.govSection('BWA', h), 'gov.settle'));
});

test('4.1: yeniden cizim imzasi kart, tesis rakami ve oyun tarihiyle tazelenir; inspector imzaya ve uc dala baglar', async () => {
  assert.equal(GC.govSig('BWA'), 'yeni', 'masada kart yok: olustur dugmesi');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } } });
  sync();
  const s1 = GC.govSig('BWA');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 2 } } });
  sync();
  const s2 = GC.govSig('BWA');
  assert.notEqual(s1, s2, 'kart degisti');
  const it = act('item:create', { item: { type: 'marker', layerId: L, title: 'Maden', icon: { key: 'zm:mine_site' }, geometry: { type: 'Point', coordinates: [24, -22] }, economy: { kind: 'mine', owner: 'BWA', income: 100 } } }).item;
  sync();
  const s3 = GC.govSig('BWA');
  assert.notEqual(s3, s2, 'tesis aylik neti');
  act('item:update', { id: it.id, patch: { economy: { kind: 'mine', owner: 'BWA', income: 200 } } });
  sync();
  assert.notEqual(GC.govSig('BWA'), s3, 'yalniz tesis rakami degisti (ogenin damgasi korunur)');
  const s4 = GC.govSig('BWA');
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  sync();
  assert.notEqual(GC.govSig('BWA'), s4, 'oyun tarihi');
  // kaynak: inspector imzasi ve cagri yerleri
  const src = fs.readFileSync(new URL('../../public/js/panels/inspector.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
  assert.match(src, /JSON\.stringify\(\[model\.kind, model\.id, flat, model\.editable, model\.fullAdmin, extra, govSig\(model\.id\)\]\)/);
  const body = (name) => { const at = src.indexOf(`function ${name}(`); return src.slice(at, src.indexOf('\n}\n', at)); };
  const bc = body('buildCountry');
  const ro = bc.slice(bc.indexOf('if (!model.editable) {'), bc.indexOf('return frag;'));
  assert.match(ro, /govSection\(code, /, 'delege dali');
  // SPEC-v36 6.3: masada kart ozeti en ustte, ad ve gorunum kapali kartta, gorunurluk sonra
  assert.ok(bc.lastIndexOf('govSection(code, ') < bc.indexOf("frag.append(gov ? countryLookSection(main, shown) : section('', ...main));") && bc.lastIndexOf('govSection(code, ') < bc.indexOf('frag.append(visibilityBlock('), 'masada ozet en ustte, gorunurlukten once');
  assert.match(body('buildItem'), /const state = isStateItem\(item\);[\s\S]*state \? govSection\(id, /); // SPEC-v46 3.5: ayni sinama tek yardimcida (countries-state.js)
});

test('4.2: baglanti yokken yazim saklanir, denetimler pasif; baglanti gelince gider. Baska sekmeden gelen yama pencereyi tazeler, yazilan kutuyu ezmez', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 10 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'econ' });
  store.setConnected(false);
  assert.equal(inDialog('gov.edit.econ.inflation').disabled, false, 'kalem acik (yazim saklanir)');
  GD.selectTab('welfare');
  assert.equal(inDialog('gov.welfare.stability.low').disabled, true, 'derece dugmesi pasif');
  GD.selectTab('econ');
  const inf = put('gov.econ.inflation', '7');
  enter(inf);
  await wait(5);
  assert.equal(ops().length, 0, 'gonderilmedi');
  assert.equal(store.pendingWrites.unsent, 1);
  store.setConnected(true);
  sync(); // yeniden baglaninca tam durum
  await wait(10);
  assert.deepEqual(ops().at(-1), { kind: 'gov:update', id: 'BWA', set: { 'econ.inflation': 7 } });
  assert.equal(store.pendingWrites.unsent, 0);
  // baska sekme: GSYIH degisir; pencere tazelenir
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 99, inflation: 7 } } });
  sync();
  assert.equal(inDialog('gov.val.econ.gdp').querySelector('.gov-sv-num').textContent, '99');
  // kutuya yazilirken gelen yama kutuyu ezmez; odak cikinca tazelenir
  const gdp = put('gov.econ.gdp', '12');
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 99, inflation: 8 } } });
  sync();
  assert.equal(inDialog('gov.econ.gdp'), gdp, 'ayni kutu');
  assert.equal(gdp.value, '12');
  fire(gdp, 'keydown', { key: 'Escape' });
  await wait(50);
  assert.equal(inDialog('gov.val.econ.inflation').querySelector('.gov-sv-num').textContent, '%8');
});

test('4.2, SPEC-v37 1.1: Ayarlar: "Kartı kimler görür?" yok; delegasyon ve gizli bolumler; Siyasi partiler EN adi', async () => {
  act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'visibility' });
  assert.equal(inDialog('gov.visibility.mode'), null, 'gorunurluk secicisi kalkti');
  assert.doesNotMatch(box().textContent, /Kartı kimler görür|Sadece Kriz Masası|yalnız Kriz Masası görür/);
  const secret = inDialog('gov.secret.econ');
  secret.checked = true;
  fire(secret, 'change');
  await wait(5);
  assert.deepEqual(gov().secret, ['econ']);
  const del = box().querySelector(`[data-field="gov-del-c-${A.faction.id}"]`);
  assert.ok(del, 'delegasyon secici tarafin satiri');
  del.checked = true;
  fire(del, 'change');
  await wait(5);
  assert.deepEqual(gov().delegation, { profiles: [A.profile.id], groups: [] });
  assert.equal(M.PARTS.parties.label, 'Siyasi partiler');
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'settings', 'eski anahtar Ayarlar sekmesine');
  const src = fs.readFileSync(new URL('../../public/js/gov-model.js', import.meta.url), 'utf8');
  assert.match(src, /t\('Siyasi partiler', 'Political parties'\)/);
});
