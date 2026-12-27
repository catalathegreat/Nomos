// Nomos: kurgusal Model BM kriz haritasi. SPEC-v36 6.1-6.5 arayuzu sahte DOM'da, GERCEK sunucu kurallariyla (server/ops.js applyOp):
// ikon panelinin "Ulkeye etkisi" bolumu (etki duzenleyici, Kartta simdi, Kucuk/Orta/Buyuk, tek durum), ulke paneli ozeti (istikrar
// olceri, etkileyenler), kart penceresi (alti sekme, eski anahtarlar, Toplum gruplari, derece cubugu, Ayarlar, kasa), etki gozu,
// bildirim ve kaynak sozlesmeleri. Sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi). Rakamlar komitenin kendi
// senaryosudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const EI = await import('../../public/js/panels/economy-item.js');
const GC = await import('../../public/js/panels/gov-card.js');
const GD = await import('../../public/js/gov-dialog.js');
const RD = await import('../../public/js/render.js');
const LENS = await import('../../public/js/eco-lens.js');
const NOTE = await import('../../public/js/eco-notify.js');
const PK = await import('../../public/js/pick.js');
const { op } = await import('../../public/js/api.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

PK.initPick(ctx());
GD.setGovNames({ nameOf: (c) => ({ BWA: 'Botsvana', ZAF: 'Güney Afrika' }[c] || c), choices: () => [] });

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
let L = '';
let A = null;
let B = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const choose = (n, value) => { assert.ok(n, 'dugum yok'); n.value = value; fire(n, 'change'); };
const item = (id) => S.items.find((i) => i.id === id);
const W = (key, amount) => ({ section: 'welfare', key, amount });
const h = {
  fieldRow: (text, node) => { const n = new FakeEl('div'); n.className = 'insp-field'; n.append(`${text}: `, node); return n; },
  readRow: (text, v) => { const n = new FakeEl('div'); n.className = 'insp-field ro'; n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  section: (title, ...kids) => { const n = new FakeEl('section'); n.className = 'insp-sec'; n.append(title, ...kids.filter(Boolean)); return n; },
  selectControl: (name, options, value, onChange) => {
    const n = new FakeEl('select');
    n.dataset.field = name;
    for (const o of options) { const x = new FakeEl('option'); x.value = o.value; x.append(o.label); n.append(x); }
    n.value = value;
    n.addEventListener('change', () => onChange(n.value));
    return n;
  },
  sendItem: (id, patch) => op('item:update', { id, patch }),
  liveItem: (id) => (viewer ? store.view().itemsById.get(id) : store.rawItem(id)),
  focusNext: () => {},
  countries: { countryAt: () => 'BWA', forEachBaseFeature: (fn) => { fn({}, 'BWA'); fn({}, 'ZAF'); }, isCountryRemoved: () => false, getCountryName: () => '' },
};
const model = (id) => {
  const fullAdmin = !viewer && !store.isViewingAs();
  return { kind: 'item', id, item: fullAdmin ? store.rawItem(id) : store.view().itemsById.get(id), fullAdmin };
};
const section = (id) => EI.economySection(model(id), h);
const marker = (more = {}) => act('item:create', {
  item: { type: 'marker', layerId: L, title: 'Kurum', icon: { key: 'zm:government' }, geometry: { type: 'Point', coordinates: [25.9, -24.6] }, ...more },
}).item.id;
const box = () => modalBox();
const inDialog = (f) => field(box(), f);

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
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

test('6.1 (duman s34): ulke verisi panelden sonra gelirse "Tesis yap" onerisi ulkeyi yine bulur; kullanicinin "Sahipsiz" secimi ezilmez', async () => {
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'moderate' } } });
  sync();
  const id = marker({ title: 'Geç Kurum' });
  sync();
  const ulkeler = h.countries;
  try {
    h.countries = { ...ulkeler, countryAt: () => null }; // ulke verisi henuz yok
    section(id);
    h.countries = ulkeler; // veri geldi, panel yeniden cizilir
    click(field(section(id), 'economy.create'));
    await wait(5);
    assert.equal(item(id).economy.owner, 'BWA', 'oneri ulkeyi yeniden sordu');
    // kullanici bilerek bos (Sahipsiz) secerse sonradan gelen veri onu ezmez
    const id2 = marker({ title: 'Sahipsiz Kurum' });
    sync();
    const s1 = section(id2);
    choose(field(s1, 'economy.new.owner'), '');
    click(field(section(id2), 'economy.create'));
    await wait(5);
    assert.equal(item(id2).economy.owner, undefined, 'bilincli secim korundu');
  } finally {
    h.countries = ulkeler;
  }
});

test('6.1: etki duzenleyici: + Etki ekle, adimlayici (sifiri atlar), alan secici, sayi kutusu kisaltmayla, sil; Kartta simdi; hazir etki; tur degisimi', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 1.2e9 }, welfare: { stability: 'moderate' } } });
  const id = marker({ economy: { kind: 'institution', owner: 'BWA', upkeep: 300 } });
  sync();
  let sec = section(id);
  assert.match(sec.textContent, /Ülkeye etkisi/);
  assert.match(sec.textContent, /Etki yok: bu ikon ülkenin derecelerini değiştirmiyor/);
  assert.match(sec.textContent, /Bağlı olduğu ülke/);
  click(field(sec, 'economy.effects.add'));
  await wait(5);
  assert.deepEqual(item(id).economy.effects, [W('stability', 1)], 'yeni etki: once genel istikrar');
  sec = section(id);
  assert.deepEqual(sec.querySelectorAll('.eco-chip').map((n) => n.textContent), ['Genel istikrar +1']);
  assert.match(sec.querySelector('.eco-now').textContent, /Ülke durumunda şimdi.*Genel istikrar Orta → Yüksek/);
  click(field(sec, 'economy.effects.0.plus'));
  await wait(5);
  assert.equal(item(id).economy.effects[0].amount, 2);
  click(field(section(id), 'economy.effects.0.minus'));
  await wait(5);
  click(field(section(id), 'economy.effects.0.minus'));
  await wait(5);
  assert.equal(item(id).economy.effects[0].amount, -1, 'sifir atlanir (silmek icin cop)');
  assert.equal(field(section(id), 'economy.effects.0.minus').getAttribute('aria-label'), 'Bir basamak azalt');
  // alan secici gruplu: derece gruplari ve ekonomi sayilari
  const sel = field(section(id), 'economy.effects.0.field');
  assert.deepEqual(sel.querySelectorAll('optgroup').map((g) => g.getAttribute('label')).slice(0, 2), ['Devlet ve güvenlik', 'Altyapı']);
  assert.equal(sel.querySelectorAll('optgroup').at(-1).getAttribute('label'), 'Ekonomi sayıları');
  choose(sel, 'econ.gdp');
  await wait(5);
  assert.deepEqual(item(id).economy.effects, [{ section: 'econ', key: 'gdp', amount: 1 }]);
  const amt = field(section(id), 'economy.effects.0.amount');
  amt.value = '-2 Mn';
  fire(amt, 'change');
  await wait(5);
  assert.deepEqual(item(id).economy.effects, [{ section: 'econ', key: 'gdp', amount: -2000000 }]);
  click(field(section(id), 'economy.effects.0.remove'));
  await wait(5);
  assert.equal('effects' in item(id).economy, false, 'bos etki listesi yazilmaz');
  // hazir etki dugmesi turun listesini koyar
  click(field(section(id), 'economy.effects.preset'));
  await wait(5);
  assert.deepEqual(item(id).economy.effects, [W('stability', 1)]);
  assert.equal(field(section(id), 'economy.effects.preset'), null, 'hazir listeyle ayniysa dugme yok');
  // tur degisince elle degismemis hazir etki yenisiyle degisir
  choose(field(section(id), 'economy.kind'), 'health');
  await wait(5);
  assert.deepEqual(item(id).economy.effects, [{ section: 'health', key: 'epidemicRisk', amount: -1 }, { section: 'health', key: 'quarantine', amount: 1 }]);
  // hasarli ikon: yongalar yarim deger, tek durum aciklamasi
  act('item:update', { id, patch: { status: 'damaged', economy: { ...item(id).economy, effects: [W('stability', 1)] } } });
  sync();
  sec = section(id);
  assert.deepEqual(sec.querySelectorAll('.eco-chip').map((n) => n.textContent), ['Genel istikrar +0,5']);
  assert.match(sec.querySelector('.eco-now').textContent, /Ülke durumunda şimdi \(bütün ikonlarla\).*Genel istikrar Orta \(bütün ikonlar \+0,5\)/, 'taban ile su an ayni: ok yerine butun ikonlarin toplami (2A inceleme)');
});

test('6.1, 2.4: Kucuk / Orta / Buyuk kartin GSYIH ya da taban gelirinden tutar verir; kurumda gideri doldurur; kart yoksa dugme yok', async () => {
  const id = marker({ economy: { kind: 'institution', owner: 'BWA' } });
  sync();
  assert.equal(field(section(id), 'economy.size.medium'), null, 'kart yok');
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { gdp: 1.2e9 } } });
  sync();
  const sec = section(id);
  assert.match(sec.querySelector('.eco-sizes').textContent, /Aylık giderYokKüçükOrtaBüyük/);
  assert.equal(field(sec, 'economy.size.none').getAttribute('aria-pressed'), 'true', 'SPEC-v42 3.4: o anki boy secili');
  click(field(sec, 'economy.size.medium'));
  await wait(5);
  assert.equal(item(id).economy.upkeep, 1000000, 'aylik GSYIH x %1');
  const mine = marker({ icon: { key: 'zm:mine_site' }, economy: { kind: 'mine', owner: 'BWA' } });
  sync();
  click(field(section(mine), 'economy.size.large'));
  await wait(5);
  assert.equal(item(mine).economy.income, 3000000, 'maden geliri doldurur');
  // tutar kutusu kisaltma okur
  const inc = field(section(mine), 'economy.income');
  assert.equal(inc.value, '3.000.000', 'binlik ayiricili');
  inc.value = '2,5 Mn';
  fire(inc, 'change');
  await wait(5);
  assert.equal(item(mine).economy.income, 2500000);
  // "Tesisi kaldir" "..." menusunde
  const more = field(section(mine), 'economy.more');
  assert.equal(more.tagName, 'DETAILS');
  assert.ok(more.querySelector('[data-field="economy.remove"]'));
});

test('6.1: delege tek satir; sahibin delegasyonu rakam ve etki yongalarini gorur; rakip gormez; delege hicbir yere yazamaz', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', welfare: { stability: 'moderate' }, delegation: { profiles: [A.profile.id], groups: [] } } });
  const id = marker({ status: 'damaged', economy: { kind: 'institution', owner: 'BWA', upkeep: 300, effects: [W('stability', 1)] } });
  viewer = A.profile.id;
  sync();
  let sec = section(id);
  assert.ok(sec.classList.contains('eco-ro'));
  assert.match(sec.querySelector('.eco-ro-line').textContent, /^Kamu kurumu · Botsvana · Hasarlı$/);
  assert.deepEqual(sec.querySelectorAll('.eco-chip').map((n) => n.textContent), ['Genel istikrar +0,5']);
  assert.match(sec.textContent, /Aylık gider: 300 Pula/);
  assert.equal(sec.querySelectorAll('input, select, textarea').length, 0);
  viewer = B.profile.id;
  sync();
  sec = section(id);
  assert.match(sec.querySelector('.eco-ro-line').textContent, /Kamu kurumu · Botsvana · Hasarlı/);
  assert.equal(sec.querySelectorAll('.eco-chip').length, 0, 'rakip etki gormez');
  assert.doesNotMatch(sec.textContent, /Genel istikrar|300/);
  assert.equal(sec.querySelectorAll('input, select, textarea').length, 0);
  assert.deepEqual(sec.querySelectorAll('button').map((b) => b.dataset.field), ['economy.card'], 'yalniz salt okunur "Karti ac"');
  // rakip delegenin ogesinde rozet yok, delegasyonda var
  assert.equal(RD.economyBadge(store.view().itemsById.get(id)), null);
  viewer = A.profile.id;
  sync();
  assert.ok(RD.economyBadge(store.view().itemsById.get(id)));
});

// SPEC-v37 3.8: istikrar kadraninin degeri ve dokumu
const stabVal = (sec) => sec.querySelector('[data-stat="stability"]').querySelector('.gov-dial-val').textContent;
const stabDetail = (sec) => { const n = sec.querySelector('[data-stat="stability"]').querySelector('.gov-dial-detail'); return n ? n.textContent : ''; };

test('6.3, SPEC-v37 3.8: ulke paneli: istikrar kadrani "Yüksek" ve "taban Orta, +1"; etkileyenler en cok 5 ve "Hepsi"; delegasyon dokumu, rakip yalniz deger', async () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 5000 }, welfare: { stability: 'moderate' }, delegation: { profiles: [A.profile.id], groups: [] } } });
  const uni = marker({ title: 'Gaborone Üniversitesi', economy: { kind: 'institution', owner: 'BWA', upkeep: 300, effects: [W('stability', 1)] } });
  sync();
  let sec = GC.govSection('BWA', h);
  assert.equal(stabVal(sec), 'Yüksek');
  assert.equal(stabDetail(sec), 'taban Orta, +1');
  assert.equal(sec.querySelector('.gov-m6').querySelectorAll('i.on').length, 5);
  assert.match(sec.querySelector('.zm-sec-sum').textContent, /^İstikrar Yüksek · Kasa 5\.000 Pula$/);
  assert.match(sec.querySelector('[data-stat="budget"]').textContent, /ayda -300 Pula/);
  assert.match(sec.querySelector('.gov-head-del').textContent, /^Delegasyon: Kuzey/, 'serit ve delegasyon adi');
  assert.match(sec.textContent, /Kasa tarih ilerleyince kendiliğinden güncellenir\. Son: 01\/03\/1975/);
  const row = field(sec, `gov.inf.${uni}`);
  assert.match(row.textContent, /Gaborone Üniversitesi.*Genel istikrar \+1 · ayda -300 Pula/);
  assert.equal(row.dataset.zmLocal, '1', 'yalniz gorunum');
  // tiklayinca render.focusItem (cizim modulu bu sahnede kurulmadi: cagri harita olmadan duser); pencere acilmaz
  try { fire(row, 'click'); } catch { /* render kurulmadi */ }
  assert.equal(modalRoot.children.length, 0, 'pencere acilmaz');
  assert.match(row.getAttribute('aria-label'), /haritada göster$/);
  // elle isleme "..." altinda yedek
  const more = field(sec, 'gov.more');
  assert.ok(more && more.querySelector('[data-field="gov.settle"]'));
  // imza: ikon hasar alinca degisir (kartin damgasi ayni)
  const sig = GC.govSig('BWA');
  act('item:update', { id: uni, patch: { status: 'damaged' } });
  sync();
  assert.notEqual(GC.govSig('BWA'), sig);
  sec = GC.govSection('BWA', h);
  assert.equal(stabVal(sec), 'Orta');
  assert.equal(stabDetail(sec), 'taban Orta, +0,5');
  assert.match(field(sec, `gov.inf.${uni}`).textContent, /Hasarlı/);
  // 5'ten fazla: "Hepsi (N)"
  for (let i = 0; i < 5; i++) marker({ title: `Maden ${i}`, icon: { key: 'zm:mine_site' }, economy: { kind: 'mine', owner: 'BWA', income: 10 + i } });
  sync();
  sec = GC.govSection('BWA', h);
  assert.equal(sec.querySelectorAll('.gov-inf-row').length, 5);
  assert.equal(field(sec, 'gov.inf.all').textContent, 'Hepsi (6)');
  // delegasyon: sunucunun dokumuyle taban; rakip: yalniz deger
  act('item:update', { id: uni, patch: { status: 'active' } });
  viewer = A.profile.id;
  sync();
  sec = GC.govSection('BWA', h);
  assert.equal(stabVal(sec), 'Yüksek');
  assert.equal(stabDetail(sec), 'taban Orta, +1');
  viewer = B.profile.id;
  sync();
  sec = GC.govSection('BWA', h);
  assert.equal(stabVal(sec), 'Yüksek');
  assert.equal(stabDetail(sec), '', 'rakipte taban yok');
  assert.doesNotMatch(sec.textContent, /taban/);
  assert.match(field(sec, `gov.inf.${uni}`).textContent, /Kamu kurumu/, 'rakip: etki yerine tur');
  assert.doesNotMatch(field(sec, `gov.inf.${uni}`).textContent, /etkisi girilmedi/);
});

test('6.4, SPEC-v37 3.2: Tüm veriler: bes sekme ve eski anahtar alt bolumu acar; Toplum gruplari, "Yalnız dolu alanlar", + Alan ekle, derece cubugu ve ok tuslari', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', welfare: { stability: 'moderate', corruption: 'high' }, cabinet: [{ role: 'Başkan', name: 'K' }] } });
  const id = marker({ economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] } });
  sync();
  GD.openGovDialog('BWA', { tab: 'cabinet' });
  assert.deepEqual(box().querySelectorAll('[role="tab"]').map((n) => n.textContent), ['Ekonomi ve kasa', 'Toplum', 'Siyaset', 'Olaylar', 'Ayarlar']);
  assert.equal(inDialog('gov.tab.summary').textContent, 'Durum', 'Durum ekranina donus sekme seridinin disinda');
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'politics');
  const cab = box().querySelector('[data-part="cabinet"]');
  assert.equal(cab.open, true, 'eski anahtarin alt bolumu acik');
  assert.match(cab.querySelector('summary').textContent, /Kabine \(1\)/);
  assert.equal(box().querySelector('[data-part="parties"]').open, false, 'bos liste kapali');
  assert.ok(inDialog('gov.parties.add'), 'kapali blokta da ekleme dugmesi');
  // sekme seridi tasma solmasi
  const strip = box().querySelector('.gov-tabs');
  Object.assign(strip, { scrollWidth: 900, clientWidth: 380, scrollLeft: 0 });
  fire(strip, 'scroll');
  assert.equal(box().querySelector('.gov-tabs-wrap').dataset.more, 'right');
  Object.assign(strip, { scrollLeft: 520 });
  fire(strip, 'scroll');
  assert.equal(box().querySelector('.gov-tabs-wrap').dataset.more, 'left');
  // Toplum: dolu kartta "Yalniz dolu alanlar" acik; istikrar her zaman; "şu an Yüksek (+1)"
  GD.selectTab('welfare');
  assert.equal(inDialog('gov.onlyFilled').checked, true);
  assert.ok(inDialog('gov.welfare.stability'));
  assert.equal(inDialog('gov.welfare.education'), null, 'bos alan gizli');
  assert.match(box().querySelector('[data-part="group.state"] summary').textContent, /Devlet ve güvenlik 1\/4/);
  const stab = inDialog('gov.welfare.stability').parentNode;
  assert.match(stab.textContent, /Orta/);
  assert.match(stab.querySelector('.gov-lvl-now').textContent, /^şu an Yüksek \(\+1\)$/);
  // derece bolmeleri: yazi aria-label'da, alti button[aria-pressed]
  const btns = inDialog('gov.welfare.stability').querySelectorAll('button');
  assert.deepEqual(btns.map((b) => b.getAttribute('aria-label')), ['Yok', 'Yetersiz', 'Düşük', 'Orta', 'Yüksek', 'Çok yüksek']);
  assert.deepEqual(btns.map((b) => b.getAttribute('aria-pressed')), ['false', 'false', 'false', 'true', 'false', 'false']);
  // ok tusu bir basamak
  fire(inDialog('gov.welfare.stability'), 'keydown', { key: 'ArrowRight' });
  await wait(700);
  assert.equal(S.govs.BWA.welfare.stability, 'high');
  // + Alan ekle: gizli alani gosterir ve odaklar
  const add = inDialog('gov.addField.social');
  assert.ok(add.querySelectorAll('option').some((o) => o.value === 'education'));
  choose(add, 'education');
  assert.ok(inDialog('gov.welfare.education'), 'eklenen alan gorunur');
  const only = inDialog('gov.onlyFilled');
  only.checked = false;
  fire(only, 'change');
  assert.ok(inDialog('gov.welfare.rail'), 'butun alanlar');
  assert.ok(item(id));
});

test('6.4, SPEC-v37 3.2: Durum ekrani (etkileyenler, haber bandi, kasa satiri, "..."); Ayarlar (not, sil); kasaya Ekle; kart yokken Hizli baslangic', async () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 1000 }, welfare: { stability: 'moderate' }, events: [{ date: '1975-01-01', text: 'Bir' }, { date: '1975-02-01', text: 'İki' }, { date: '1975-02-15', text: 'Üç' }, { date: '1975-02-20', text: 'Dört' }] } });
  const id = marker({ title: 'Üniversite', status: 'destroyed', economy: { kind: 'institution', owner: 'BWA', upkeep: 300, effects: [W('stability', 1)] } });
  sync();
  GD.openGovDialog('BWA');
  const text = box().textContent;
  assert.match(text, /Etkileyenler/);
  assert.match(field(box(), `gov.inf.${id}`).textContent, /Yok edildi/);
  assert.match(box().querySelector('.gov-news').textContent, /^Haberler/);
  const news = box().querySelectorAll('.gov-news-text').map((n) => n.textContent);
  assert.deepEqual(news, ['Dört', 'Üç', 'İki'], 'son 3 olay, en yenisi once');
  assert.match(text, /Kasa her tarih ilerleyişinde kendiliğinden güncellenir\. Son: 01\/03\/1975/);
  assert.ok(field(box(), 'gov.more').querySelector('[data-field="gov.settle"]'), 'elle isleme yedek');
  assert.equal(inDialog('gov.notes'), null, 'not Ayarlar sekmesinde');
  // Ekonomi ve kasa: "Tesisler ve etkiler" tablosu (telefonda kart listesi: data-label)
  GD.selectTab('treasury');
  const table = box().querySelector('table.gov-fac-table');
  assert.deepEqual(table.querySelectorAll('th').map((n) => n.textContent), ['Ad', 'Tür', 'Durum', 'Aylık net', 'Etkiler', '']);
  const tr = table.querySelector(`tr[data-facility="${id}"]`);
  assert.deepEqual(tr.querySelectorAll('td').map((n) => n.dataset.label || ''), ['Ad', 'Tür', 'Durum', 'Aylık net', 'Etkiler', '']);
  assert.match(tr.textContent, /Yok edildi/);
  assert.match(tr.textContent, /Genel istikrar \+1 \(etkisiz\)/);
  // Kasaya ekle: pozitif tutar, "Ekle"
  click(inDialog('gov.ledgerAdd'));
  field(modalBox(), 'gov.ledger.amount').value = '2 B';
  click(modalBox().querySelectorAll('.modal-foot button').find((b) => b.textContent === 'Ekle'));
  await wait(10);
  assert.equal(S.govs.BWA.econ.budget, 3000);
  // eksi tutar reddedilir
  GD.selectTab('econ');
  click(inDialog('gov.ledgerAdd'));
  field(modalBox(), 'gov.ledger.amount').value = '-5';
  click(modalBox().querySelectorAll('.modal-foot button').find((b) => b.textContent === 'Çıkar'));
  await wait(10);
  assert.match(modalBox().textContent, /Sıfırdan büyük bir tutar yazın/);
  click(modalBox().querySelectorAll('.modal-foot button').find((b) => b.textContent === 'Vazgeç'));
  await wait(10);
  assert.equal(S.govs.BWA.econ.budget, 3000);
  // Ayarlar: gorunurluk secicisi ve Excel'den al yok (SPEC-v37 1.1, 3.2)
  GD.selectTab('settings');
  for (const f of ['gov.notes', 'gov.reset']) assert.ok(inDialog(f), f);
  for (const f of ['gov.visibility.mode', 'gov.import']) assert.equal(inDialog(f), null, f);
  assert.ok(box().querySelector('[data-part="visibility"]'));
  await (async () => { GD.closeGovDialog(); await wait(5); modalRoot.replaceChildren(); })();
  // kart yokken hazir profiller (SPEC-v38 kisim 2.2); "Boş başla" Ekonomi sekmesini acar, kutu kisaltma okur
  GD.openGovDialog('ZAF');
  assert.match(box().textContent, /Bu ülke nasıl başlasın\?/);
  click(inDialog('gov.blank'));
  click(inDialog('gov.edit.econ.budget')); // SPEC-v39 Asama 4 (bilincli degisiklik): kutu kalemle acilir
  const budget = inDialog('gov.econ.budget');
  budget.value = '12 Mn';
  fire(budget, 'input');
  fire(budget, 'keydown', { key: 'Enter' });
  await wait(10);
  assert.equal(S.govs.ZAF.econ.budget, 12000000);
});

test('6.2: etki gozu yalniz rozet goren izleyicide; lejant satiri kaydi; rozet sol ust ve cakisma cozumunde kendi isareti', () => {
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  marker({ economy: { kind: 'institution', owner: 'BWA', upkeep: 3 } });
  sync();
  assert.equal(LENS.lensAvailable(store.view().items), true, 'Kriz Masasi');
  assert.equal(LENS.lensAvailable(store.view().items, { secretHidden: true }), false, 'sunum ve gozuyle bak');
  viewer = A.profile.id;
  sync();
  assert.equal(LENS.lensAvailable(store.view().items), true, 'sahibin delegasyonu');
  viewer = B.profile.id;
  sync();
  assert.equal(LENS.lensAvailable(store.view().items), false, 'rakip');
  assert.equal(LENS.setLens(true), false, 'kurulmadan acilmaz');
  assert.doesNotThrow(() => LENS.initEcoLens({}));
  assert.equal(RD.badgeOrigin({ w: 30, h: 30, ax: 15, ay: 15 }, 'eco'), '23px 23px');
  assert.equal(RD.badgeOrigin({ w: 30, h: 30, ax: 15, ay: 15 }, 'fort'), '-7px -3px', 'eski rozetler ayni');
  const src = fs.readFileSync(new URL('../../public/js/render.js', import.meta.url), 'utf8');
  assert.match(src, /const OWN_MARKS = '[^']*\.zm-eco-badge'/, 'seviye rozeti etki rozetini ortmez');
  const css = fs.readFileSync(new URL('../../public/css/gov.css', import.meta.url), 'utf8');
  assert.match(css, /\.zm-eco-badge \{[^}]*top: -8px; left: -8px;/, 'sol ust (hasar kosesi sag ustte)');
  assert.match(css, /\.zm-eco-badge\.zm-eco-c-damaged \{ border-style: dashed; \}/);
  assert.match(css, /#map-wrap\.zm-eco-lens \.leaflet-marker-icon\.zm-icon:not\(:has\(\.zm-eco-badge\)\) \{ opacity: 0\.22; \}/);
  assert.match(fs.readFileSync(new URL('../../public/js/legend.js', import.meta.url), 'utf8'), /export function setEcoLegend\(provider\)/);
});

test('6.5: bildirim adimi: ilk durum ve sessiz kipte yalniz taban; durum degisince tek metin; Kriz Masasi rakam yazimini bildirmez', () => {
  const st = (status, upkeep = 300) => ({
    govs: { BWA: { welfare: { stability: 'moderate' } } }, layers: [],
    items: [{ id: 'u', type: 'marker', title: 'Gaborone Üniversitesi', status, economy: { kind: 'institution', owner: 'BWA', upkeep, effects: [W('stability', 1)] } }],
  });
  const nameOf = () => 'Botsvana';
  let r = NOTE.ecoNotifyStep(null, st('active'), { desk: true, nameOf });
  assert.equal(r.text, '', 'ilk tam durum');
  r = NOTE.ecoNotifyStep(r.base, st('damaged'), { desk: true, quiet: true, nameOf });
  assert.equal(r.text, '', 'onizleme ve gozuyle bak');
  r = NOTE.ecoNotifyStep(r.base, st('active'), { desk: true, nameOf });
  assert.equal(r.text, 'Gaborone Üniversitesi yeniden çalışıyor: Botsvana istikrarı Orta → Yüksek');
  r = NOTE.ecoNotifyStep(r.base, st('active', 900), { desk: true, nameOf });
  assert.equal(r.text, '', 'masa rakam yazdi: bildirim yok');
  r = NOTE.ecoNotifyStep(r.base, st('destroyed'), { desk: true, nameOf });
  assert.match(r.text, /^Gaborone Üniversitesi yok edildi: Botsvana istikrarı Yüksek → Orta/);
  assert.equal(r.diffs[0].itemId, 'u');
  assert.doesNotThrow(() => NOTE.initEcoNotify({}));
});

test('kaynak: yeni dosyalar baglam notu, em dash yok, LF, her t( iki argumanli; modul kaydi CRLF; inspector "+ Ekle" ve ulke "Ad ve gorunum"', () => {
  const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  for (const f of ['public/js/eco-lens.js', 'public/js/eco-notify.js', 'public/js/panels/economy-item.js', 'public/js/legend.js']) {
    const src = read(f);
    assert.equal(src.includes('\u2014'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
  }
  for (const f of ['public/js/eco-lens.js', 'public/js/eco-notify.js']) {
    const src = read(f);
    assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /, f);
    assert.equal(/[^\x00-\x7F]/.test(src.replace(/\bt\(\s*'(?:[^'\\]|\\.)*'\s*,\s*'(?:[^'\\]|\\.)*'/g, '')), false, `${f}: yorumlar ASCII`);
  }
  const mp = read('public/js/main-panels.js');
  assert.ok(mp.split('\n').slice(0, -1).every((l) => l.endsWith('\r')), 'main-panels CRLF');
  assert.match(mp, /\{ key: 'eco-lens', path: '\.\/eco-lens\.js', fn: 'initEcoLens', label: \['Etki gözü', 'Effect lens'\] \},/);
  assert.match(mp, /\{ key: 'eco-notify', path: '\.\/eco-notify\.js', fn: 'initEcoNotify', label: \['Etki bildirimi', 'Effect notifications'\] \},/);
  const insp = read('public/js/panels/inspector.js');
  assert.ok(insp.split('\n').slice(0, -1).every((l) => l.endsWith('\r')), 'inspector CRLF');
  const flat = insp.replace(/\r\n/g, '\n');
  assert.match(flat, /const addRow = model\.fullAdmin && item\.type === 'marker' \? addMoreRow\(id, !forces, !economy\) : null;\n  if \(addRow\) frag\.append\(addRow\);/);
  assert.match(flat, /frag\.append\(gov \? countryLookSection\(main, shown\) : section\('', \.\.\.main\)\);/);
  assert.match(flat, /t\('\+ Ekle:', '\+ Add:'\)/);
});
