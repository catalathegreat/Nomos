// Nomos: kurgusal Model BM kriz haritasi. SPEC-v36 asama 2A iki bagimsiz incelemenin bulgulari (C:/wt/tmp-v33/v36/asama2A-duzeltme.md):
// her duzeltme icin duzeltme olmadan dusen test. Saf modul (gov-model), sahte DOM'da GERCEK sunucu kurallariyla panel ve pencere
// (v25-komutanlik-ortak.js sahnesi) ve kaynak/CSS sozlesmeleri. Rakamlar komitenin kendi senaryosudur. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const M = await import('../../public/js/gov-model.js');
const EI = await import('../../public/js/panels/economy-item.js');
const GC = await import('../../public/js/panels/gov-card.js');
const GD = await import('../../public/js/gov-dialog.js');
const RD = await import('../../public/js/render.js');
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
const model = (id) => ({ kind: 'item', id, item: store.rawItem(id), fullAdmin: true });
const section = (id) => EI.economySection(model(id), h);
const marker = (more = {}) => act('item:create', {
  item: { type: 'marker', layerId: L, title: 'Kurum', icon: { key: 'zm:government' }, geometry: { type: 'Point', coordinates: [25.9, -24.6] }, ...more },
}).item.id;
const box = () => modalBox();
const inDialog = (f) => field(box(), f);
const toastText = () => dom.toasts.textContent;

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

// ---------------------------------------------------------------- saf model

test('bulgu 1: kayit noktasi onizlemesi (desk false, ham kart ve ham economy): cardView etkiyi uygular, ozetle ayni deger; delege eff dokumu korunur', () => {
  const raw = { currency: 'Pula', welfare: { stability: 'moderate', education: 'low' } };
  const items = [{ id: 'u', type: 'marker', economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1), W('education', 1)] } }];
  const state = { items, govs: { BWA: raw } };
  const v = M.cardView(raw, { state, owner: 'BWA', desk: false });
  const sum = M.summaryOf(raw, { state, owner: 'BWA', desk: false });
  assert.equal(v.card.welfare.stability, 'high', 'onizlemede etkin deger (onceden taban Orta)');
  assert.equal(v.card.welfare.education, 'moderate');
  assert.equal(sum.levels.find(([k]) => k === 'stability')[1], v.card.welfare.stability, 'olcer ve ozet ayni deger');
  assert.equal(v.explain['welfare.stability'].base, 'moderate', 'onizleme Kriz Masasinindir: dokum var');
  // delegenin kopyasi: ikonlarda economy yok, kart zaten etkin ve eff tasir; ikinci kez uygulanmaz
  const del = { welfare: { stability: 'high' }, eff: { 'welfare.stability': { base: 'moderate', value: 'high', sum: 1, applied: true, parts: [], other: 1 } } };
  const dv = M.cardView(del, { state: { items: [{ id: 'u', type: 'marker', economyView: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] } }] }, owner: 'BWA' });
  assert.equal(dv.card.welfare.stability, 'high');
  assert.equal(dv.explain['welfare.stability'].base, 'moderate');
  // rakip: eff yok, economy yok: aynen
  const rv = M.cardView({ welfare: { stability: 'high' } }, { state: { items: [] }, owner: 'BWA' });
  assert.deepEqual(rv.explain, {});
  assert.equal(rv.card.welfare.stability, 'high');
});

test('bulgu 6: delegasyon goruntusu (partial): gorunumden cikan tesis yalniz gorunen neti degistirdiyse bildirim yok; etkin derece degistiyse aylik net yazilmadan', () => {
  const card = { currency: 'Pula', welfare: { stability: 'high' }, updatedAt: 1 };
  const mine = { id: 'm', type: 'marker', title: 'Orapa Madeni', economyView: { kind: 'mine', owner: 'BWA', income: 2600000 } };
  const before = M.ecoSnapshot({ items: [mine], govs: { BWA: card } }, { desk: false });
  const hidden = M.ecoSnapshot({ items: [], govs: { BWA: card } }, { desk: false });
  assert.equal(M.ecoDiff(before, hidden, { onlyCauses: false }).length, 1, 'eski davranis: kaldirildi bildirimi');
  assert.deepEqual(M.ecoDiff(before, hidden, { onlyCauses: false, partial: true }), [], 'gizlenme: bildirim yok');
  assert.deepEqual(M.ecoDiff(hidden, before, { onlyCauses: false, partial: true }), [], 'yeniden gorunme: bildirim yok');
  // tesis gercekten silindi: sunucunun etkin karti da degisti (istikrar dustu): yalniz derece yazilir
  const gone = M.ecoSnapshot({ items: [], govs: { BWA: { ...card, welfare: { stability: 'moderate' } } } }, { desk: false });
  const d = M.ecoDiff(before, gone, { onlyCauses: false, partial: true });
  assert.deepEqual(d.map((x) => [x.cause, x.changes.map((c) => c.field)]), [['removed', ['welfare.stability']]]);
  // durum degisimi (hasar) partial'da da aylik neti yazar
  const dmg = M.ecoSnapshot({ items: [{ ...mine, status: 'damaged' }], govs: { BWA: card } }, { desk: false });
  assert.deepEqual(M.ecoDiff(before, dmg, { onlyCauses: false, partial: true })[0].changes.map((c) => c.field), ['monthly']);
});

test('bulgu 7: bildirim basliginda "$&", "$$", "$`" ve "$\'" adi bozmaz', () => {
  for (const title of ['A $& B', 'Kasa $$ 2', 'X $` Y', "Z $' W"]) {
    const d = [{ owner: 'BWA', itemId: 'u', cause: 'damaged', title, changes: [{ field: 'welfare.stability', from: 'high', to: 'moderate' }] }];
    assert.equal(M.ecoNotifyText(d, { nameOf: () => 'Botsvana' }), `${title} hasar aldı: Botsvana istikrarı Yüksek → Orta`);
  }
});

test('bulgu 13, 14: etkileyenler istikrari dusuren hasarli ikonu parasi olan ikondan once koyar; etki metni ikon paneliyle ayni ayarli deger', () => {
  const items = [
    { id: 'k', type: 'marker', title: 'Kasane gümrüğü', economy: { kind: 'port', owner: 'BWA', income: 900000 } },
    { id: 'o', type: 'marker', title: 'Orapa', economy: { kind: 'mine', owner: 'BWA', income: 3000000, effects: [W('mining', 1)] } },
    { id: 'i', type: 'marker', title: 'Francistown isyanı', status: 'damaged', economy: { kind: 'unrest', owner: 'BWA', effects: [W('stability', -1)] } },
    { id: 'p', type: 'marker', title: 'Plan', status: 'planned', economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 2)] } },
    { id: 'f', type: 'marker', title: 'Lobatse', status: 'damaged', economy: { kind: 'factory', owner: 'BWA', income: 300000, effects: [W('manufacturing', 1)] } },
  ];
  const rows = M.influencers({ items }, 'BWA', { desk: true });
  assert.deepEqual(rows.map((r) => r.id), ['i', 'o', 'f', 'k', 'p']);
  assert.equal(M.influenceText(rows[0]), 'Genel istikrar -0,5', 'hasarli: yarim (onceden nominal -1)');
  assert.match(M.influenceText(rows[2], 'Pula'), /^İmalat kapasitesi \+0,5 · ayda \+150\.000\sPula$/); // SPEC-v39 Asama 4 incelemesi: bir milyonun alti tam yazilir ("B" Bin mi milyar mi belli degildi)
});

test('bulgu 3, 4, 18: alan secicide baska satirin hedefi pasif; sinir disi tutar nedeniyle reddedilir; "Kartta simdi" toplamin butun ikonlarin oldugunu soyler', () => {
  const g = EI.effectFieldGroups(new Set(['welfare.stability']));
  const opt = (id) => g.flatMap((x) => x.options).find((o) => o.value === id);
  assert.equal(opt('welfare.stability').disabled, true);
  assert.equal(opt('welfare.education').disabled, false);
  assert.equal(EI.effectFieldGroups().flatMap((x) => x.options).some((o) => o.disabled), false, 'taken yoksa hepsi acik');
  assert.match(EI.effectAmountProblem('econ', 'inflation', 150), /En çok ±100 puan/);
  assert.equal(EI.effectAmountProblem('econ', 'inflation', 100), '', 'puan siniri dahil');
  assert.equal(EI.effectAmountProblem('econ', 'inflation', -12.5), '');
  assert.match(EI.effectAmountProblem('econ', 'gdp', 1e15), /çok büyük/);
  assert.match(EI.effectAmountProblem('econ', 'employed', 0.2), /Sıfırdan farklı/, 'kisi alaninda 0a yuvarlanan tutar');
  assert.match(EI.effectAmountProblem('econ', 'gdp', null), /Sıfırdan farklı/);
  assert.equal(EI.nowLineText('Genel istikrar', 'moderate', 'moderate', '+0,5', M.levelLabel), 'Genel istikrar Orta (bütün ikonlar +0,5)');
  assert.equal(EI.nowLineText('Genel istikrar', 'moderate', 'high', '+1', M.levelLabel), 'Genel istikrar Orta → Yüksek');
});

// ---------------------------------------------------------------- sahte DOM, gercek sunucu kurallari

test('bulgu 3, 4: tarayicidaki gibi: kullanilan alan secilince satir silinmez (uyari); enflasyona 150 yazilinca satir kalir (uyari)', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', welfare: { stability: 'moderate' } } });
  const id = marker({ economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1), W('education', 1), { section: 'econ', key: 'inflation', amount: 2 }] } });
  sync();
  const sel = field(section(id), 'economy.effects.2.field');
  const stab = sel.querySelectorAll('option').find((o) => o.value === 'welfare.stability');
  assert.equal(stab.disabled, true, 'ilk satirin hedefi ucuncu satirda pasif');
  assert.equal(sel.querySelectorAll('option').find((o) => o.value === 'econ.inflation').disabled, false, 'kendi hedefi acik');
  choose(sel, 'welfare.stability');
  await wait(5);
  assert.equal(item(id).economy.effects.length, 3, 'satir silinmedi');
  assert.match(toastText(), /Bu alanın etkisi zaten var/);
  dom.toasts.replaceChildren();
  const amt = field(section(id), 'economy.effects.2.amount');
  amt.value = '150';
  fire(amt, 'change');
  await wait(5);
  assert.deepEqual(item(id).economy.effects.at(-1), { section: 'econ', key: 'inflation', amount: 2 }, 'satir ve tutari yerinde');
  assert.match(toastText(), /En çok ±100 puan/);
  assert.equal(amt.value, '2', 'kutu onceki degere doner');
});

test('bulgu 2: rakam gormeyen rakipte "Hepsi (N)" listeyi yerinde uzatir (panel ve pencere); Kriz Masasinda tabloya gider', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', welfare: { stability: 'moderate' } } });
  for (let i = 0; i < 7; i++) marker({ title: `Maden ${i}`, icon: { key: 'zm:mine_site' }, economy: { kind: 'mine', owner: 'BWA', income: 10 + i } });
  viewer = B.profile.id;
  sync();
  const sec = GC.govSection('BWA', h);
  assert.equal(sec.querySelectorAll('.gov-inf-row').length, 5);
  click(field(sec, 'gov.inf.all'));
  assert.equal(sec.querySelectorAll('.gov-inf-row').length, 7, 'yerinde uzadi (onceden 5 kaliyordu)');
  assert.equal(field(sec, 'gov.inf.all'), null, 'dugme kalkti');
  assert.equal(modalRoot.children.length, 0, 'pencere acilmadi');
  GD.openGovDialog('BWA');
  await wait(5);
  assert.equal(inDialog('gov.tab.econ'), null, 'tablo sekmesi (Tüm veriler baglantisi) yok');
  click(inDialog('gov.inf.all'));
  assert.equal(box().querySelectorAll('.gov-inf-row').length, 7, 'pencerede de yerinde');
  GD.closeGovDialog();
  await wait(5);
  // Kriz Masasi: "Hepsi" Ekonomi ve kasa sekmesindeki tabloya gider
  viewer = null;
  sync();
  GD.openGovDialog('BWA');
  await wait(5);
  click(inDialog('gov.inf.all'));
  assert.equal(box().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'econ');
  assert.equal(box().querySelectorAll('tr[data-facility]').length, 7);
});

test('bulgu 1: onizlemede ulke paneli ve kart penceresi etkin degeri yazar (olcer, ozet satiri, Toplum alani ayni)', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', welfare: { stability: 'moderate', education: 'low' } } });
  marker({ title: 'Gaborone Üniversitesi', economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 1), W('education', 1)] } });
  sync();
  // kayit noktasi onizlemesi: Kriz Masasi salt okunur (isDesk false), store.view() ham kart ve ham economy tasir
  const raw = store.view();
  const restore = { isViewingAs: store.isViewingAs, view: store.view };
  store.isViewingAs = () => true;
  store.view = () => raw;
  try {
    const sec = GC.govSection('BWA', h);
    assert.equal(sec.querySelector('[data-stat="stability"]').querySelector('.gov-dial-val').textContent, 'Yüksek', 'kadran etkin deger (onceden Orta)');
    assert.match(sec.querySelector('.zm-sec-sum').textContent, /^İstikrar Yüksek/);
    // SPEC-v37 3.2: Durum ekraninin karosunda da etkin deger
    GD.openGovDialog('BWA');
    await wait(5);
    const tile = box().querySelector('[data-part="tile.social"]');
    assert.ok(tile, 'Sosyal yasam karosu');
    const row = tile.querySelectorAll('.gov-mrow').find((n) => n.dataset.row === 'welfare.education');
    assert.equal(row.querySelector('.gov-mrow-val').textContent, 'Orta', 'karo etkin deger (taban Dusuk)');
    assert.equal(box().querySelectorAll('.gov-step').length, 0, 'onizleme salt okunur: adimlayici yok');
    GD.selectTab('welfare');
    await wait(5);
    const edu = box().querySelectorAll('.gov-field').find((n) => /Eğitim/.test(n.textContent));
    assert.ok(edu, 'egitim satiri');
    assert.match(edu.textContent, /Orta/, 'Toplum alani etkin deger (taban Dusuk)');
  } finally {
    Object.assign(store, restore);
  }
});

test('bulgu 11: ulke panelinde "Karti ac" ozetin hemen altinda, etkileyenler listesinden ve "Diger islemler"den once', () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 5000 }, welfare: { stability: 'moderate' } } });
  for (let i = 0; i < 6; i++) marker({ title: `Maden ${i}`, icon: { key: 'zm:mine_site' }, economy: { kind: 'mine', owner: 'BWA', income: 10 + i } });
  sync();
  const sec = GC.govSection('BWA', h);
  const order = sec.all().map((n) => (n.dataset.field === 'gov.open' ? 'open' : n.classList.contains('gov-inf-row') ? 'inf' : n.dataset.field === 'gov.more' ? 'more' : '')).filter(Boolean);
  assert.equal(order[0], 'open', `sira: ${order.join(',')}`);
  assert.ok(order.indexOf('more') > order.lastIndexOf('inf'), '"Diger islemler" en sonda');
});

test('bulgu 15, 19: Toplum "Devlet ve guvenlik" grubunda Genel istikrar ilk satir; derece cubugu tek Tab duragi (secili bolme)', async () => {
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', welfare: { stability: 'moderate', governmentControl: 'high' } } });
  sync();
  GD.openGovDialog('BWA', { tab: 'welfare' });
  await wait(5);
  const grp = box().querySelector('[data-part="group.state"]');
  const first = grp.querySelector('.gov-lvl-group');
  assert.equal(first.dataset.field, 'gov.welfare.stability', 'istikrar basta (onceden Devlet denetimi)');
  const btns = first.querySelectorAll('button');
  assert.deepEqual(btns.map((b) => b.getAttribute('tabindex')), ['-1', '-1', '-1', '0', '-1', '-1'], 'yalniz secili bolme Tab duragi');
  // bos derece: ilk bolme durak
  const only = inDialog('gov.onlyFilled');
  only.checked = false;
  fire(only, 'change');
  const empty = inDialog('gov.welfare.judiciary').querySelectorAll('button');
  assert.deepEqual(empty.map((b) => b.getAttribute('tabindex')), ['0', '-1', '-1', '-1', '-1', '-1']);
});

test('bulgu 16: "Diger islemler" acikken Esc yalniz menuyu kapatir (pencerenin Esc dinleyicisi defaultPrevented olayi atlar)', async () => {
  act('session:update', { patch: { settings: { gameDate: '1975-03-01' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 5000 } } });
  sync();
  const det = GD.moreMenu('gov.more', [new FakeEl('button')]);
  det.open = true;
  const r = fire(det, 'keydown', { key: 'Escape' });
  assert.equal(det.open, false, 'menu kapandi');
  assert.equal(r.prevented, true, 'pencere kapanmaz');
  const r2 = fire(det, 'keydown', { key: 'Escape' });
  assert.equal(r2.prevented, false, 'kapali menude Esc pencereye gider');
});

// ---------------------------------------------------------------- kaynak ve CSS sozlesmeleri

test('bulgu 8, 17: gov.css odak halkasi --accent ile; --focus-ring renk olarak kullanilmaz; Etki gozu basili hali gecerli; sekme seridi pencerede yapiskan', () => {
  const css = fs.readFileSync(new URL('../../public/css/gov.css', import.meta.url), 'utf8');
  assert.doesNotMatch(css, /outline:[^;]*var\(--focus-ring\)/, '--focus-ring bir golge degeri: outline rengi olamaz');
  assert.doesNotMatch(css, /\dpx\s+var\(--focus-ring\)/, '--focus-ring bir golge degeri: baska golgenin rengi olamaz');
  const n = (css.match(/:focus-visible\s*\{\s*outline: 2px solid var\(--accent\)/g) || []).length;
  assert.ok(n >= 7, `odak kurallari --accent (${n})`);
  assert.match(css, /\.eco-lens-btn\.on, \.eco-lens-btn\[aria-pressed="true"\] \{[^}]*box-shadow: inset 0 0 0 2px var\(--text\)/);
  assert.match(css, /\.gov-modal \.gov-tabs-wrap \{[^}]*position: sticky/);
  assert.match(css, /\.gov-panel \[data-part\] \{ scroll-margin-top: \d+px; \}/);
});

test('bulgu 5, 9: rozet ipucu ad gelince tazelenir: render.js refreshEcoBadges (ulke adlari, kart, ulke ve devlet yamasi) ve gov-dialog ad saglayicisi', () => {
  const r = fs.readFileSync(new URL('../../public/js/render.js', import.meta.url), 'utf8');
  const g = fs.readFileSync(new URL('../../public/js/gov-names.js', import.meta.url), 'utf8');
  assert.match(r, /export function refreshEcoBadges\(\)/);
  assert.match(r, /if \(ecoNamesTouched\(detail\)\) refreshEcoBadges\(\);/);
  assert.match(r, /store\.on\('countriesLoaded', \(\) => refreshEcoBadges\(\)\)/);
  assert.match(g, /setGovNames\(\{[\s\S]*?\}\);\s*\/\/[^\n]*\n\s*try \{ refreshEcoBadges\(\); \}/);
  assert.equal(RD.refreshEcoBadges(), 0, 'harita kurulmadan bos gecer');
});
