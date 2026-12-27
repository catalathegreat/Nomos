// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v42 bolum 2, ekran: "Ülkeleri kur" adaylari, kurulum ekraninda ve
// Durum ekraninda "Kim oynuyor?" satiri. GERCEK sunucu kurallariyla (server/ops.js applyOp); sahte olan yalniz soket ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const { setupCandidates, countryHits } = await import('../../public/js/gov-setup-many.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const BOTH = { TUR: ['Türkiye', 'Turkey'], SYR: ['Suriye', 'Syria'], IRQ: ['Irak', 'Iraq'], EGY: ['Mısır', 'Egypt'], GRC: ['Yunanistan', 'Greece'], FRA: ['Fransa', 'France'],
  USA: ['Amerika Birleşik Devletleri', 'United States of America'] };
GD.setGovNames({ nameOf: (c) => (BOTH[c] || [c])[0], both: (c) => (BOTH[c] ? { tr: BOTH[c][0], en: BOTH[c][1] } : null), choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, viewer || masa), ...(viewer ? {} : { profiles: st.profiles }) }); };
const party = (name, n = 1, faction = {}) => act('party:create', { name, account: n ? { username: `u${name.length}${Math.random().toString(36).slice(2, 8)}`, password: 'gizli-sifre' } : null, faction });
const box = () => modalBox();
const at = (f) => field(box(), f);
const click = async (f) => { const n = at(f); assert.ok(n, f); fire(n, 'click'); await wait(30); };
const sent = () => net.sent.filter((x) => x.kind.startsWith('gov:'));
const who = () => box().querySelector('[data-part="player"] .gov-player-who').textContent;

beforeEach(async () => {
  GD.closeGovDialog();
  await wait(5);
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Kurulum', admin: masa });
  viewer = null;
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = applyOp(S, masa, { kind, ...data }, { passHash: HASH }); sync(); return r.data || {}; };
  sync();
  await GD.govDialogReady();
});

test('adaylar: ad eslesen taraf (TR ya da EN), birlik, tesis, sinir ve il degisikligi, devlet ogesi; bilinmeyen ve gizlenen ulke gelmez', () => {
  const all = Object.entries(BOTH).map(([code, names]) => ({ code, names }));
  const marker = (o) => ({ id: `i_${Math.random().toString(36).slice(2)}`, type: 'marker', geometry: { type: 'Point', coordinates: [1, 1] }, icon: { echelon: 'none' }, ...o });
  const state = {
    profiles: [], factions: [{ id: 'f1', name: 'TURKEY' }, { id: 'f2', name: 'Kuzey', country: 'GRC' }, { id: 'f3', name: 'Milis', country: '-' }],
    items: [marker({ geometry: { type: 'Point', coordinates: [43, 36] }, forces: [{ typeId: 't', count: 5 }] }), marker({ geometry: { type: 'Point', coordinates: [0, 0] }, factionId: 'f1' }), marker({}),
      marker({ economy: { kind: 'port', owner: 'EGY' } }), { id: 'i_devletdevlet', type: 'polygon', kind: 'state', title: 'Orfe' }],
    countries: { 'SYR-1234': { owner: 'i_devletdevlet' }, FRA: { hidden: true, geometry: {} }, XXX: { geometry: {} }, IRQ: { style: {} } },
  };
  let asked = 0;
  const at2 = ([x]) => { asked++; return x > 40 ? 'IRQ' : null; };
  assert.deepEqual(setupCandidates(state, { all, at: at2 }).map((x) => [x.id, x.why]),
    [['TUR', 'party'], ['GRC', 'party'], ['i_devletdevlet', 'state'], ['IRQ', 'unit'], ['EGY', 'facility'], ['SYR', 'border']]);
  assert.equal(asked, 2, 'birlik olmayan ikon aranmaz');
  assert.equal(setupCandidates(state, { all, at: at2, first: 'SYR' })[0].id, 'SYR');
});

test('arama: tam ad ilk sonuctur; "abd" + Enter ABD Virjin Adalari eklemez', () => {
  const list = [['VIR', 'ABD Virjin Adaları'], ['USA', 'Amerika Birleşik Devletleri', 'ABD'], ['NGA', 'Nijerya'], ['NER', 'Nijer'], ['SSD', 'Güney Sudan'], ['SDN', 'Sudan']].map(([code, ...names]) => ({ code, names }));
  const codes = (q) => countryHits(list, q).map((x) => x.code);
  assert.deepEqual(codes('abd'), ['USA', 'VIR']);
  assert.deepEqual(codes('nijer'), ['NER', 'NGA']);
  assert.deepEqual(codes('sudan'), ['SDN', 'SSD']);
  assert.deepEqual(codes('zzz'), []);
});

test('tek ulke kurulumu: adi tutan taraf secili, sonucu yazar; "Kimse" ve baska taraf secilir; tek gov:setup', async () => {
  const tr = party('Türkiye');
  const other = party('Kuzey', 0);
  sync();
  GD.openGovDialog('TUR');
  const chip = (id) => at(`gov.setup.party.${id}`);
  assert.equal(chip(tr.faction.id).getAttribute('aria-pressed'), 'true');
  assert.match(box().textContent, /Türkiye: 1 giriş bu ülkenin kasasını ve "Neden\?" sayfasını görecek\./);
  await click('gov.setup.party.none');
  assert.match(box().textContent, /yalnız Kriz Masası görecek/);
  assert.equal(chip('none').getAttribute('aria-pressed'), 'true');
  await click(`gov.setup.party.${other.faction.id}`);
  assert.match(box().textContent, /Kuzey tarafının girişi yok/);
  await click(`gov.setup.party.${tr.faction.id}`);
  assert.equal(sent().length, 0, 'secim yazmaz');
  await click('gov.setup.done');
  assert.deepEqual(sent(), [{ kind: 'gov:setup', list: [{ id: 'TUR', kind: 'middle', size: 'm', currency: 'TRY', party: tr.faction.id }] }]);
  assert.deepEqual(S.govs.TUR.delegation.profiles, [tr.profile.id]);
  assert.equal(who(), 'Türkiye · 1 giriş');
  assert.equal(box().querySelector('.gov-head-del'), null, 'delegasyon satiri ikinci kez yazilmaz');
});

test('"Ülkeleri kur" ulke sinirlari inmeden acilirsa aciklar; sinirlar gelince adaylar eklenir, masanin secimi kalir', async () => {
  const MC = await import('../../public/js/countries-core.js');
  const layer = act('layer:create', { layer: { name: 'H' } }).layer.id;
  const st = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Orfe', geometry: { type: 'Polygon', coordinates: [[[10, 10], [12, 10], [12, 12], [10, 10]]] } } }).item.id;
  party('Türkiye');
  sync();
  assert.equal(MC.countriesReady(), false);
  GD.openSetupMany();
  await wait(50);
  const tile = (id) => box().querySelector(`[data-many="${id}"]`);
  assert.ok(tile(st));
  assert.equal(tile('TUR'), null);
  assert.match(box().textContent, /Ülke sınırları yükleniyor/);
  await click(`many.size.${st}`);
  const size = at(`many.size.${st}`).textContent;
  MC.features.set('TUR', { type: 'Feature', id: 'TUR', properties: { name: 'Turkey', nameTr: 'Türkiye' }, geometry: null });
  store.emit('countriesLoaded', 1);
  await wait(30);
  assert.ok(tile('TUR'), 'sinirlar gelince aday gelir');
  assert.match(tile('TUR').textContent, /Türkiye/);
  assert.equal(at(`many.size.${st}`).textContent, size, 'secim kalir');
  MC.features.delete('TUR');
});

test('haritadaki adi uzun ulke yaygin kisa adla da tutar: ABD', () => {
  const usa = party('ABD');
  sync();
  GD.openGovDialog('USA');
  assert.equal(at(`gov.setup.party.${usa.faction.id}`).getAttribute('aria-pressed'), 'true');
});

test('Durum ekrani: taraf degistirme, elle secilmis delegasyon ve kimse; delege satiri gormez', async () => {
  const tr = party('Türkiye');
  const gr = party('Yunanistan');
  const extra = party('Danışman', 1, null);
  act('gov:setup', { list: [{ id: 'TUR', party: tr.faction.id }] });
  sync();
  GD.openGovDialog('TUR');
  await click('gov.player.edit');
  await click(`gov.player.${gr.faction.id}`);
  assert.deepEqual(sent(), [{ kind: 'gov:player', id: 'TUR', party: gr.faction.id }]);
  assert.equal(who(), 'Yunanistan · 1 giriş');
  // Ayarlar'dan elle eklenen giris: satir soyler, taraf degisince kalir
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [gr.profile.id, extra.profile.id], groups: [] } } });
  sync();
  await click('gov.player.edit');
  assert.match(box().textContent, /Ayrıca elle seçilmiş 1 giriş de görüyor/);
  await click(`gov.player.${tr.faction.id}`);
  assert.deepEqual(S.govs.TUR.delegation.profiles, [extra.profile.id, tr.profile.id]);
  await click('gov.player.edit');
  await click('gov.player.none');
  assert.equal(who(), 'kimse');
  assert.equal('delegation' in S.govs.TUR, false);
  act('gov:player', { id: 'TUR', party: tr.faction.id });
  viewer = S.profiles.find((p) => p.id === tr.profile.id);
  sync();
  assert.equal(box().querySelector('[data-part="player"]'), null);
  assert.equal(box().querySelector('[data-field^="gov.player"]'), null);
});

test('yeniden cizim kaydirma yerini korur: telefonda dokunulan her dugme pencereyi basa aliyordu', async () => {
  party('Türkiye');
  act('gov:setup', { list: [{ id: 'TUR' }] });
  sync();
  GD.openGovDialog('TUR');
  await wait(20);
  const body = box().querySelector('.modal-body');
  const panel = box().querySelector('.gov-panel');
  const append = panel.append.bind(panel);
  panel.append = (...n) => { body.scrollTop = 0; append(...n); }; // tarayicinin bosalan panelde yaptigi
  body.scrollTop = 800;
  await click('gov.player.edit');
  assert.equal(body.scrollTop, 800);
  GD.selectTab('politics');
  assert.equal(body.scrollTop, 0, 'baska sekme kendi basindan acilir');
});

test('iliskiler: kurulum satir yazmaz, notr ulkeler katta durur; kaydirinca karo dogar, silinince notre doner (SPEC-v46 O1)', async () => {
  act('gov:setup', { list: ['TUR', 'SYR', 'IRQ', 'EGY', 'GRC'].map((id) => ({ id })) });
  sync();
  assert.equal(S.govs.TUR.relations, undefined);
  GD.openGovDialog('TUR', { tab: 'relations' });
  const tiles = (root) => [...root.querySelectorAll('.gov-rel')].length;
  const fold = () => at('gov.relations.neutral');
  assert.equal(fold().textContent, '4 ülkeyle ilişki nötr (5/10)');
  assert.equal(tiles(box()), 0, 'kat acilmadan karolar kurulmaz');
  fold().parentNode.open = true;
  fire(fold().parentNode, 'toggle');
  assert.equal(tiles(box()), 4);
  store.connected = true;
  const range = at('gov.relations.new.SYR');
  range.value = '8';
  fire(range, 'change');
  await wait(900); // yazim kuyrugu
  sync();
  assert.deepEqual(S.govs.TUR.relations, [{ name: '', code: 'SYR', score: 8 }]);
  assert.deepEqual(S.govs.SYR.relations, [{ name: '', code: 'TUR', score: 8 }], 'puan iki yonlu');
  assert.equal(at('gov.relations.0.name'), null, 'yazi kutusu yok');
  assert.equal(at('gov.relations.0.remove').getAttribute('aria-label'), 'Suriye: satırı sil');
  assert.equal(fold().textContent, '3 ülkeyle ilişki nötr (5/10)');
  await click('gov.relations.add');
  assert.equal(box().querySelectorAll('.gov-row').length, 1);
  await click('gov.relations.0.edit');
  assert.equal(at('gov.relations.0.name').value, 'Suriye');
});

test('gozlemci girisi "Kim oynuyor?" secenegi degildir; eskiden secilmisse gorunur', async () => {
  const { partiesOf } = await import('../../public/js/gov-player.js');
  party('Türkiye');
  const d = makeProfile({ username: 'gozcu', displayName: 'Suriye', role: 'observer', passHash: HASH });
  S.profiles.push(d);
  assert.deepEqual(partiesOf(S).map((x) => x.name), ['Türkiye']);
  assert.deepEqual(partiesOf(S, [d.id]).map((x) => x.name), ['Türkiye', 'Suriye']);
});
