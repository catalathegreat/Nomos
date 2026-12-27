// Nomos: kurgusal Model BM kriz haritasi. SPEC-v35 4.3 ve 1.6: ikon panelindeki "Ekonomi" bolumu (ekonomik tesis), haritadaki
// gelir/gider rozeti ve "Tarihi ilerlet" penceresinin "Gelir ve giderleri isle" adimi. GERCEK sunucu kurallariyla (server/ops.js
// applyOp); sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi). Rakamlar komitenin kendi senaryosudur; gercek
// ulke verisi yok. Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { ctx, dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const EI = await import('../../public/js/panels/economy-item.js');
const GD = await import('../../public/js/gov-dialog.js');
const RD = await import('../../public/js/render.js');
const RE = await import('../../public/js/roundend.js');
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
let viewer = null; // null: Kriz Masasi; yoksa delege
let L = '';
let A = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  store.setState({ ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) });
};
const sentItems = () => net.sent.filter((x) => x.kind === 'item:update');
const click = (n) => { assert.ok(n, 'dugum yok'); fire(n, 'click'); };
const choose = (n, value) => { assert.ok(n, 'dugum yok'); n.value = value; fire(n, 'change'); };

// inspector form yardimcilarinin sahte esleri (forceForm kalibi); yazim gercek soketten (api.op) gider
const countryCalls = [];
const h = {
  fieldRow: (text, node) => { const n = new FakeEl('div'); n.className = 'insp-field'; n.append(`${text}: `, node); return n; },
  readRow: (text, v) => { const n = new FakeEl('div'); n.className = 'insp-field ro'; n.append(`${text}: `, v instanceof FakeEl ? v : String(v)); return n; },
  section: (title, ...kids) => { const n = new FakeEl('section'); n.className = 'insp-sec'; n.append(title, ...kids.filter(Boolean)); return n; },
  selectControl: (name, options, value, onChange) => {
    const n = new FakeEl('select');
    n.dataset.field = name;
    n.opts = options;
    for (const o of options) { const x = new FakeEl('option'); x.value = o.value; x.append(o.label); n.append(x); }
    n.value = value;
    n.addEventListener('change', () => onChange(n.value));
    return n;
  },
  numberControl: (name, value, onChange) => {
    const n = new FakeEl('input');
    n.dataset.field = name;
    n.value = String(value ?? '');
    n.addEventListener('change', () => onChange(Number(n.value)));
    return n;
  },
  sendItem: (id, patch) => op('item:update', { id, patch }),
  liveItem: (id) => (viewer ? store.view().itemsById.get(id) : store.rawItem(id)),
  focusNext: () => {},
  countries: {
    countryAt: (ll) => { countryCalls.push(ll); return ll.lng > 20 && ll.lng < 29 && ll.lat < -17 ? 'BWA' : null; },
    forEachBaseFeature: (fn) => { fn({}, 'BWA'); fn({}, 'ZAF'); fn({}, '-99'); },
    isCountryRemoved: () => false,
    getCountryName: (c) => ({ ZAF: 'Güney Afrika' }[c] || ''),
  },
};
const model = (id) => {
  const fullAdmin = !viewer && !store.isViewingAs();
  return { kind: 'item', id, item: fullAdmin ? store.rawItem(id) : store.view().itemsById.get(id), fullAdmin };
};
const section = (id) => EI.economySection(model(id), h);
const marker = (more = {}) => act('item:create', {
  item: { type: 'marker', layerId: L, title: 'Kuyu', icon: { key: 'zm:oil_field' }, geometry: { type: 'Point', coordinates: [24.7, -24.6] }, ...more },
}).item.id;
const item = (id) => S.items.find((i) => i.id === id);

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  countryCalls.length = 0;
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

test('4.3, SPEC-v36 6.1: glifi taninan isarette acik oneri (tur glifinden, ulke ikonun ulkesinden); tek tik tesis yap hazir etkiyle; sade isarette istenince', async () => {
  const id = marker();
  sync();
  const sec = section(id);
  assert.ok(sec, 'masada bolum var');
  assert.equal(sec.tagName, 'DETAILS');
  assert.ok(sec.classList.contains('eco-new'));
  assert.equal(sec.open, true, 'taninan glif: oneri acik');
  assert.match(sec.textContent, /Ülkeye etkisi/);
  // v36 son inceleme: artikelsiz kalip ("a Oil field" yanlisi)
  assert.match(sec.textContent, /İkona göre tür: Petrol sahası\. Botsvana ülkesine bağlı tesis yapılsın mı\?/);
  assert.match(sec.textContent, /Hazır etki: Enerji üretimi \+1/);
  assert.equal(field(sec, 'economy.new.kind').value, 'oil', 'glif zm:oil_field -> Petrol sahasi');
  assert.equal(field(sec, 'economy.new.owner').value, 'BWA', 'ikonun bulundugu ulke');
  assert.deepEqual(countryCalls.at(-1), { lat: -24.6, lng: 24.7 });
  // secici: basta "Bagli degil", ulkeler ve devletler; uc harfli olmayan kod yok
  const owners = field(sec, 'economy.new.owner').querySelectorAll('option').map((o) => o.value);
  assert.equal(owners[0], '');
  assert.ok(owners.includes('BWA') && owners.includes('ZAF') && !owners.includes('-99'));
  assert.deepEqual(field(sec, 'economy.new.owner').querySelectorAll('option').map((o) => o.textContent).slice(1), ['Botsvana', 'Güney Afrika'], 'ad: countries.js, yoksa kart penceresinin adlandiricisi');
  // ikinci cizim secimi silmez (taslak)
  choose(field(sec, 'economy.new.kind'), 'refinery');
  assert.equal(field(section(id), 'economy.new.kind').value, 'refinery');
  // yazmayan denetimler yerel, dugme yazar
  assert.equal(field(sec, 'economy.new.kind').dataset.zmLocal, '1');
  assert.equal(field(sec, 'economy.create').dataset.zmWrite, '1');
  click(field(section(id), 'economy.create'));
  await wait(5);
  assert.deepEqual(sentItems(), [{ kind: 'item:update', id, patch: { economy: { kind: 'refinery', owner: 'BWA', effects: [{ section: 'welfare', key: 'manufacturing', amount: 1 }] } } }]);
  assert.deepEqual(item(id).economy, { kind: 'refinery', owner: 'BWA', effects: [{ section: 'welfare', key: 'manufacturing', amount: 1 }] });
  assert.equal(item(id).icon.key, 'zm:oil_field', 'ikonun glifi degismez');
  // glifi tanınmayan sade isaret: bolum yok (inspector "+ Ekle" satiri); istenince seciciler, ulke bulunamadi ipucu
  const sea = marker({ geometry: { type: 'Point', coordinates: [-30, 10] }, icon: { key: 'zm:infantry' } });
  sync();
  assert.equal(section(sea), null, 'sade isaret');
  EI.requestEconomyCard(sea);
  const s2 = section(sea);
  assert.equal(s2.open, true);
  assert.equal(field(s2, 'economy.new.kind').value, 'custom', 'bilinmeyen glif Diger');
  assert.equal(field(s2, 'economy.new.owner').value, '');
  assert.match(s2.textContent, /İkonun bulunduğu ülke bulunamadı/);
  click(field(s2, 'economy.create'));
  await wait(5);
  assert.deepEqual(item(sea).economy, { kind: 'custom' }, 'bagli olmayan tesis');
  // isaret disinda bolum yok
  const area = act('item:create', { item: { type: 'circle', layerId: L, title: 'Alan', geometry: { type: 'Point', coordinates: [24, -22] }, radiusKm: 5 } }).item.id;
  sync();
  assert.equal(section(area), null);
});

test('4.3: tesiste tur, sahip, aylik gelir ve gider, durum ve not dogru item:update yazar; aylik net; Karti ac; Tesisi kaldir', async () => {
  const id = marker({ economy: { kind: 'oil', owner: 'BWA' } });
  sync();
  let sec = section(id);
  assert.ok(sec.classList.contains('eco-item') && !sec.classList.contains('eco-new'));
  assert.equal(sec.open, true, 'tesis karti acik gelir');
  assert.equal(field(sec, 'economy.kind').value, 'oil');
  assert.equal(field(sec, 'economy.owner').value, 'BWA');
  assert.equal(field(sec, 'economy.card'), null, 'sahibin karti yok: Karti ac yok');
  choose(field(sec, 'economy.income'), '2000000');
  await wait(5);
  choose(field(section(id), 'economy.upkeep'), '500000');
  await wait(5);
  assert.deepEqual(sentItems().map((x) => x.patch), [
    { economy: { kind: 'oil', owner: 'BWA', income: 2000000 } },
    { economy: { kind: 'oil', owner: 'BWA', income: 2000000, upkeep: 500000 } },
  ], 'butun alan gider, onceki rakam korunur');
  sec = section(id);
  assert.match(sec.textContent, /Aylık net: \+1\.500\.000/);
  assert.match(sec.querySelector('.zm-sec-sum').textContent, /Petrol sahası · Botsvana · \+1,5\sMn\/ay/);
  // SPEC-v36 2.2, 6.1: tek durum. Ikonun durum yongasi (status) surer; bolumde aciklama ve "Kapali" anahtari
  assert.equal(field(sec, 'economy.state'), null, 'ikinci durum grubu yok');
  act('item:update', { id, patch: { status: 'damaged' } });
  sync();
  sec = section(id);
  assert.match(sec.textContent, /Aylık net: \+500\.000/, 'hasarli: gelir yariya');
  assert.match(sec.textContent, /Hasarlı: gelir ve etkiler yarıda/);
  const closed = field(sec, 'economy.closed');
  assert.equal(closed.getAttribute('type'), 'checkbox');
  assert.equal(closed.dataset.zmWrite, '1');
  closed.checked = true;
  fire(closed, 'change');
  await wait(5);
  assert.equal(item(id).economy.state, 'closed');
  assert.match(section(id).textContent, /Aylık net: 0/);
  assert.match(section(id).textContent, /Kapalı: gelir, gider ve etki yok/);
  const c2 = field(section(id), 'economy.closed');
  c2.checked = false;
  fire(c2, 'change');
  await wait(5);
  assert.equal('state' in item(id).economy, false, 'calisiyor: durum alani yazilmaz');
  act('item:update', { id, patch: { status: 'active' } });
  sync();
  // not (odak cikinca), tur, sahip
  const note = field(section(id), 'economy.note');
  assert.equal(note.tagName, 'TEXTAREA');
  note.value = '  Kuzey sahasi  ';
  fire(note, 'change');
  await wait(5);
  assert.equal(item(id).economy.note, 'Kuzey sahasi');
  choose(field(section(id), 'economy.kind'), 'gas');
  await wait(5);
  choose(field(section(id), 'economy.owner'), 'ZAF');
  await wait(5);
  assert.deepEqual(item(id).economy, { kind: 'gas', owner: 'ZAF', income: 2000000, upkeep: 500000, note: 'Kuzey sahasi' });
  choose(field(section(id), 'economy.owner'), '');
  await wait(5);
  assert.equal('owner' in item(id).economy, false, 'Sahipsiz: sahip alani silinir');
  assert.match(section(id).textContent, /Bir ülkeye bağlı olmayan ikon kimseyi etkilemez/);
  choose(field(section(id), 'economy.owner'), 'BWA');
  await wait(5);
  // sahibin karti varsa "Karti ac" (Ekonomi ve kasa sekmesi, SPEC-v36 TAB_ALIAS); para birimi etikette ve nette
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  sync();
  sec = section(id);
  assert.match(sec.textContent, /Aylık gelir \(Pula\)/);
  assert.match(sec.textContent, /Aylık net: \+1\.500\.000 Pula/);
  click(field(sec, 'economy.card'));
  await wait(5);
  assert.equal(modalBox().querySelector('[role="tab"][aria-selected="true"]').dataset.tab, 'econ');
  GD.closeGovDialog();
  await wait(5);
  // imza: sahibin adi, karti ve para birimi (ogenin disindan gelenler)
  const sig1 = EI.economySig(model(id));
  act('gov:update', { id: 'BWA', patch: { currency: 'Rand' } });
  sync();
  assert.notEqual(EI.economySig(model(id)), sig1);
  // kaldir ("..." menusunde): economy alani silinir, ikon kalir; bolum yeniden oneri kartina doner
  click(field(section(id), 'economy.remove'));
  await wait(5);
  assert.deepEqual(sentItems().at(-1).patch, { economy: null });
  assert.ok(item(id), 'ikon kalir');
  assert.equal(item(id).economy, undefined);
  assert.ok(section(id).classList.contains('eco-new'));
});

test('4.3: delege turu, sahibi ve durumu salt okunur gorur, rakamsiz; delegasyon rakamlari gorur; Gozuyle bak ayni suzgec', async () => {
  const id = marker({ economy: { kind: 'mine', owner: 'BWA', income: 3100, upkeep: 100, state: 'damaged', note: 'gizli not' } });
  viewer = A.profile.id;
  sync();
  let sec = section(id);
  assert.ok(sec, 'delege tesisi gorur');
  assert.ok(sec.classList.contains('eco-ro'));
  // SPEC-v36 6.1: delege tek satir ozet (tur, ulke, durum)
  assert.match(sec.textContent, /Maden · Botsvana · Hasarlı/);
  assert.doesNotMatch(sec.textContent, /3\.100|Aylık|gizli not|Madencilik|Maden verimliliği/, 'rakam, etki ve not yok');
  assert.equal(sec.querySelectorAll('input, select, textarea, button').length, 0, 'denetim yok');
  assert.equal(EI.economySig(model(id)), JSON.stringify(['BWA', 'Botsvana', false, '', 0, 0]));
  // sahibin delegasyonu: rakamlar sunucudan gelir
  viewer = null;
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', delegation: { profiles: [A.profile.id], groups: [] } } });
  viewer = A.profile.id;
  sync();
  sec = section(id);
  assert.match(sec.textContent, /Aylık gelir: 3100 Pula|Aylık gelir: 3\.100 Pula/);
  assert.match(sec.textContent, /Aylık net: \+1\.450 Pula/, 'hasarli: 3100 x 0,5 - 100');
  assert.match(sec.textContent, /Not: gizli not/);
  assert.equal(sec.querySelectorAll('input, select, textarea').length, 0);
  assert.match(field(sec, 'economy.card').textContent, /^Ülke durumunu aç$/); // SPEC-v37 3.1
  // tesis olmayan isaret delegeye bolum vermez
  viewer = null;
  const plain = marker({ icon: { key: 'zm:infantry' } });
  viewer = A.profile.id;
  sync();
  assert.equal(section(plain), null);
  // Gozuyle bak: masa delegenin suzgeciyle salt okunur
  viewer = null;
  act('gov:update', { id: 'BWA', patch: { delegation: null } });
  sync();
  store.setViewAs(A.profile.id);
  sec = section(id);
  assert.ok(sec.classList.contains('eco-ro'));
  assert.doesNotMatch(sec.textContent, /Aylık/);
  store.setViewAs(null);
  assert.ok(!section(id).classList.contains('eco-ro'));
});

test('SPEC-v36 6.2: harita rozeti simge ve yon okuyla (para, istikrar); masada ve sahibin delegasyonunda, sunumda ve gozuyle bakta yok; ipucu yaziyla', () => {
  RD.setEcoInfo((o) => ({ name: { BWA: 'Botsvana' }[o] || o, currency: 'Pula' }));
  const pos = marker({ economy: { kind: 'oil', owner: 'BWA', income: 10, upkeep: 2 } });
  const neg = marker({ economy: { kind: 'institution', owner: 'BWA', upkeep: 50, effects: [{ section: 'welfare', key: 'stability', amount: 1 }] } });
  const off = marker({ economy: { kind: 'farm', owner: 'BWA', income: 10, state: 'closed' } });
  const none = marker({ icon: { key: 'zm:infantry' } });
  sync();
  const badge = (id, opt) => RD.markerBadgesHtml(store.rawItem(id), opt);
  assert.match(badge(pos), /<span class="zm-eco-badge zm-eco-c-ok" data-eco-owner="BWA" role="img" aria-label="Botsvana · ayda \+8 Pula">/);
  assert.match(badge(pos), /data-eco="money" data-dir="up"/);
  assert.match(badge(neg), /data-eco="money" data-dir="down"/);
  assert.match(badge(neg), /data-eco="stab" data-dir="up"/, 'kurum: gider ama istikrar artirir');
  assert.match(badge(off), /zm-eco-c-closed/, 'kapali: ustu cizili');
  assert.doesNotMatch(badge(none), /zm-eco-badge/);
  assert.doesNotMatch(badge(pos, { secretHidden: true }), /zm-eco-badge/, 'sunum ve taraf gozu');
  assert.deepEqual(RD.tooltipLines(store.rawItem(neg)), ['Botsvana · ayda -50 Pula · Genel istikrar +1']);
  // sahibin delegasyonu: economyView rakam tasir, rozet var
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', delegation: { profiles: [A.profile.id], groups: [] } } });
  viewer = A.profile.id;
  sync();
  const seen = store.view().itemsById.get(pos);
  assert.ok(seen && seen.economyView && seen.economyView.income === 10, 'delegasyon rakami gorur');
  assert.match(RD.markerBadgesHtml(seen), /zm-eco-badge/);
  viewer = null;
  sync();
  store.setViewAs(A.profile.id);
  assert.doesNotMatch(RD.markerBadgesHtml(store.view().itemsById.get(pos), { secretHidden: true }), /zm-eco-badge/);
  store.setViewAs(null);
});

test('1.6: planSteps gelir ve gider adimi tarihten sonra; through yeni tarih (ids yok); tarih yoksa adim 5 hatasi; yapildiysa yok', () => {
  const plan = RE.planSteps({
    save: { on: true, name: 'K' }, date: { on: true, days: '30' }, cond: { on: false }, compare: { on: true, fromId: 'r1' }, settle: { on: true },
  }, { gameDate: '2027-01-01' });
  assert.equal(plan.error, null);
  assert.deepEqual(plan.tasks.map((x) => x.key), ['save', 'compare', 'settings', 'settle', 'compose']);
  assert.deepEqual(plan.tasks.find((x) => x.key === 'settle'), { key: 'settle', steps: [5], kind: 'gov:settle', payload: { through: '2027-01-31' } });
  // tarih ilerlemiyorsa bugunku tarihe kadar
  const only = RE.planSteps({ settle: { on: true } }, { gameDate: '2027-02-10' });
  assert.deepEqual(only.tasks, [{ key: 'settle', steps: [5], kind: 'gov:settle', payload: { through: '2027-02-10' } }]);
  // onceki calismada tarih yapildi: yeni tarih (ctx) kullanilir
  const after = RE.planSteps({ date: { on: true, days: '30' }, settle: { on: true } }, { gameDate: '2027-01-31' }, { ...RE.initialState(), done: { 2: true } });
  assert.deepEqual(after.tasks.map((x) => [x.kind, x.payload]), [['gov:settle', { through: '2027-01-31' }]]);
  const none = RE.planSteps({ settle: { on: true } }, {});
  assert.equal(none.error.step, 5);
  assert.match(none.error.tr, /Oyun tarihi yok/);
  assert.match(none.error.en, /No game date/);
  const done = RE.planSteps({ settle: { on: true } }, { gameDate: '2027-01-01' }, { ...RE.initialState(), done: { 5: true } });
  assert.equal(done.error.step, 0, 'yapilmis adim yeniden gitmez');
  assert.equal(RE.planSteps({ date: { on: true, days: '1' } }, { gameDate: '2027-01-01' }).tasks.some((x) => x.key === 'settle'), false, 'isaretsizse yok');
});

test('1.6: runSteps gercek sunucuyla: tarih ilerler, sonra tek gov:settle kasaya tam aylik neti yazar; tarih degistiyse ret', async () => {
  act('session:update', { patch: { settings: { gameDate: '2026-12-31' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 1000 } } });
  act('gov:update', { id: 'ZAF', patch: { currency: 'Rand' } });
  marker({ economy: { kind: 'mine', owner: 'BWA', income: 3100, upkeep: 0 } });
  act('gov:settle', { ids: ['BWA'], through: '2026-12-31' }); // BWA islenmis, ZAF hic islenmemis
  const plan = RE.planSteps({ date: { on: true, days: '31' }, settle: { on: true } }, { gameDate: '2026-12-31' });
  const calls = [];
  const st = await RE.runSteps(plan.tasks, RE.initialState(), { op: async (kind, payload) => { calls.push([kind, payload]); return act(kind, payload); } });
  assert.equal(st.error, null);
  assert.deepEqual(st.done, { 2: true, 5: true });
  assert.deepEqual(calls, [
    ['session:update', { patch: { settings: { gameDate: '2027-01-31' } } }],
    ['gov:settle', { through: '2027-01-31' }],
  ]);
  assert.equal(S.govs.BWA.econ.budget, 4100, 'ocak ayi tam aylik net');
  assert.equal(S.govs.BWA.settledThrough, '2027-01-31');
  assert.deepEqual(S.govs.BWA.ledger.map((x) => [x.date, x.amount]), [['2027-01-31', 3100]]);
  assert.equal(S.govs.ZAF.settledThrough, '2027-01-31', 'islenmemis kart bugunden baslar');
  assert.equal(S.govs.ZAF.ledger, undefined);
  // tarih bu arada degistiyse sunucu reddeder: adim 5 hatasi, kasa ayni
  const stale = RE.planSteps({ settle: { on: true } }, { gameDate: '2027-01-15' });
  const st2 = await RE.runSteps(stale.tasks, RE.initialState(), { op: async (kind, payload) => act(kind, payload) });
  assert.equal(st2.error.step, 5);
  assert.equal(S.govs.BWA.econ.budget, 4100);
});

test('1.6: pencere: kart varsa adim 5 tarihin altinda, en az bir kart islenmisse isaretli; kart yoksa adim yok; ozet satiri', async () => {
  act('session:update', { patch: { settings: { gameDate: '2027-01-01' } } });
  sync();
  const open = async () => {
    const done = RE.openRoundEnd({ op: async () => ({}), listRounds: async () => [] });
    await wait(30);
    const dlg = modalBox().querySelector('.modal');
    return { done, dlg, steps: dlg.querySelectorAll('fieldset.re-step') };
  };
  const cancel = async (w) => {
    click(w.dlg.querySelectorAll('button.btn').find((b) => b.textContent === 'Vazgeç'));
    await w.done;
    modalRoot.replaceChildren();
  };
  let w = await open();
  assert.deepEqual(w.steps.map((s) => s.dataset.step), ['1', '2', '3', '4'], 'kartsiz komitede adim yok (eski pencere ayni)');
  await cancel(w);
  // SPEC-v36 5: kart varsa tarihin hemen altinda bilgi satiri (adim ve isaret kutusu yok); kasalar tarihle sunucuda islenir
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula' } });
  { const { settledThrough: _x, ...rest } = S.govs.BWA; S.govs.BWA = rest; } // eslint-disable-line no-unused-vars
  sync();
  w = await open();
  assert.deepEqual(w.steps.map((s) => s.dataset.step), ['1', '2', '3', '4']);
  const info = w.dlg.querySelector('.re-info[data-step="5"]');
  assert.ok(info, 'bilgi satiri');
  assert.match(info.textContent, /Kasalar tarihle birlikte kendiliğinden güncellenir/);
  assert.equal(info.querySelectorAll('input').length, 0);
  const kids = w.dlg.querySelector('.re-body').children;
  assert.equal(kids.indexOf(info), kids.indexOf(w.steps[1]) + 1, 'tarihin hemen altinda');
  await cancel(w);
  // Uygula: kayit noktasi kapali; yalniz tarih ilerler, sunucu kasalari ayni islemde isler (gov:settle gitmez)
  const calls = [];
  const done = RE.openRoundEnd({
    op: async (kind, payload) => { calls.push([kind, payload]); const r = act(kind, payload); sync(); return r; },
    listRounds: async () => [],
  });
  await wait(30);
  const dlg = modalBox().querySelector('.modal');
  const save = dlg.querySelector('fieldset.re-step[data-step="1"] input.re-cb');
  save.checked = false;
  fire(save, 'change');
  const days = dlg.querySelector('input.re-days');
  days.value = '10';
  fire(days, 'input');
  click(dlg.querySelectorAll('button.btn').find((b) => b.classList.contains('primary')));
  const st = await done;
  modalRoot.replaceChildren();
  assert.deepEqual(calls, [['session:update', { patch: { settings: { gameDate: '2027-01-11' } } }]]);
  assert.deepEqual(st.done, { 2: true });
  assert.equal(S.govs.BWA.settledThrough, '2027-01-11', 'baslamamis kart tarihle baslar');
  assert.ok(dom.toasts.textContent.includes('kasalar güncellendi'), dom.toasts.textContent);
  // oyun tarihi yoksa da bilgi satiri durur (adim yok)
  act('session:update', { patch: { settings: { gameDate: null } } });
  sync();
  w = await open();
  assert.deepEqual(w.steps.map((s) => s.dataset.step), ['1', '2', '3', '4']);
  await cancel(w);
});

test('kaynak: economy-item.js baglam notu, em dash yok, LF, her t( iki argumanli; render ve roundend yeni metinleri; inspector cagrisi', () => {
  const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  const src = read('public/js/panels/economy-item.js');
  assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\. /);
  assert.equal(src.includes('\u2014'), false, 'em dash');
  assert.equal(src.includes('\r'), false, 'LF');
  assert.equal(/[^\x00-\x7F]/.test(src.replace(/\bt\(\s*'(?:[^'\\]|\\.)*'\s*,\s*'(?:[^'\\]|\\.)*'/g, '').replace(/ · /g, '')), false, 'yorumlarda ASCII');
  let n = 0;
  for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) { n++; assert.equal(m[2], ',', `tek dilli t('${m[1]}')`); }
  assert.ok(n > 20, `t( cagrisi (${n})`);
  assert.equal(/'Parties'/.test(src), false);
  for (const f of ['public/js/render.js', 'public/js/roundend.js']) {
    const s = read(f);
    for (const m of s.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    assert.equal(s.includes('\r'), false, `${f} LF`);
  }
  assert.match(read('public/js/roundend.js'), /t\('Kasalar tarihle birlikte kendiliğinden güncellenir', 'Treasuries update by themselves with the date'\)/);
  const insp = read('public/js/panels/inspector.js');
  assert.ok(insp.split('\n').slice(0, -1).every((l) => l.endsWith('\r')), 'inspector.js CRLF');
  const flat = insp.replace(/\r\n/g, '\n');
  assert.match(flat, /import \{ economySection, economySig \} from '\.\/economy-item\.js';/);
  // ulke yardimcilari buildItem disinda (v34-panel-yerinde: oge paneli ulke verisini dogrudan okumaz); veri gelince imza tazeler
  assert.match(flat, /const ECONOMY_COUNTRIES = Object\.freeze\(\{ countryAt, forEachBaseFeature, isCountryRemoved, getCountryName \}\);/);
  assert.match(flat, /const economy = economySection\(model, \{ \.\.\.forceForm, countries: ECONOMY_COUNTRIES \}\);/);
  assert.match(flat, /model\.item && model\.item\.type === 'marker' \? countriesReady\(\) : 0\]/, 'ulke verisi gelince tesis bolumu imzayla tazelenir');
  assert.equal((flat.match(/economySig\(model\)/g) || []).length, 2, 'imza: masa ve delege dali');
  const css = read('public/css/gov.css');
  const tail = css.slice(css.indexOf('ekonomik tesis (SPEC-v35 4.3)'));
  assert.match(tail, /\.zm-eco-badge \{[^}]*var\(--zm-map-chip-bg\)/, 'notr rozet');
  assert.match(tail, /@media \(max-width: 720px\) \{[^}]*\.eco-item \.btn, \.eco-step, \.eco-closed, \.insp-add-btn \{ min-height: 40px; \}/);
  const log = read('public/js/panels/log.js');
  assert.match(log, /onlyFields\(m\.fields, \['economy'\]\)\) pair = \['\{x\}: ekonomik tesis değiştirildi', '\{x\}: economic facility changed'\]/);
});
