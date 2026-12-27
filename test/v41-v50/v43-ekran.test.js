// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v43 2.1, 2.2, 4.2, ekran: gercek veriyle kurulum, bos kadran, kaynak
// satirlari, gecis penceresi, eski oyun tarihi, delege gozu. GERCEK sunucu kurallari ve GERCEK veri dosyasi; sahte olan yalniz soket ve sayfadir.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, modalBox, modalRoot, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const DATA = JSON.parse(fs.readFileSync(new URL('../../public/data/ulke-verisi.json', import.meta.url), 'utf8'));
let online = true;
const asked = [];
const { fetch: noFetch } = globalThis;
globalThis.fetch = async (url, ...a) => { if (!String(url).endsWith('ulke-verisi.json')) return noFetch(url, ...a); asked.push(url); return online ? { ok: true, json: async () => DATA } : { ok: false, status: 503 }; };

const GD = await import('../../public/js/gov-dialog.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { stepPair } = await import('../../public/js/panels/log.js');
const W = await import('../../public/js/world-panel.js');
const M = await import('../../public/js/gov-model.js');

const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', CHN: 'Çin', PRK: 'Kuzey Kore', TWN: 'Tayvan', SOM: 'Somali' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: () => null, choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
let last = null;
const act = (kind, payload = {}) => { last = applyOp(S, masa, { kind, ...payload }, { passHash: HASH }); return last.data; };
const sync = () => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, viewer || masa), ...(viewer ? {} : { profiles: st.profiles }) }); };
const box = () => modalBox();
const at = (f) => field(box(), f);
const shut = async () => { GD.closeGovDialog(); await wait(5); };
const text = () => box().textContent;
const click = async (f) => { const n = at(f); assert.ok(n, f); fire(n, 'click'); await wait(30); };
const open = async (id) => { GD.openGovDialog(id); await wait(30); };
const sent = () => net.sent.filter((x) => x.kind === 'gov:setup');
const real = (list) => { act('gov:setup', { list: list.map(([id, extra]) => ({ id, kind: 'real', ...extra })) }); sync(); };
const date = (d) => { act('session:update', { patch: { settings: { gameDate: d } } }); sync(); };
const dial = (k) => box().querySelector(`[data-stat="${k}"]`);

beforeEach(async () => {
  for (let i = 0; i < 3 && modalRoot.childNodes.length; i++) { GD.closeGovDialog(); await wait(5); }
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Gerçek', admin: masa });
  viewer = null;
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
  date('2026-03-01');
  await GD.govDialogReady();
});

test('veri dosyasi inmezse ekran hazir tiplerle calisir ve sonraki pencerede yeniden denenir; inince bir daha istenmez', async () => {
  online = false;
  await open('TUR');
  assert.equal(at('gov.profile.real'), null);
  assert.ok(at('gov.profile.middle'));
  await shut();
  online = true;
  await open('TUR');
  assert.equal(asked.length, 2);
  assert.equal(at('gov.profile.real').getAttribute('aria-pressed'), 'true');
  await shut();
  await open('SYR');
  assert.equal(asked.length, 2);
});

test('tek ulke kurulumu: gercek veri secili; buyukluk ve ince ayar yok; anahtar doldurur; tek gov:setup, istemci sayi gondermez', async () => {
  await open('TUR');
  assert.equal(at('gov.setup.size.m'), null);
  assert.equal(at('gov.setup.tune.gdp.up'), null);
  // SPEC-v46 K4: hazir secim yalniz kasa ve butce
  assert.equal(at('gov.setup.fill.cash').getAttribute('aria-pressed'), 'true');
  assert.match(box().querySelector('[data-real="econ.budget"]').textContent, /oyun değeri/);
  assert.match(box().querySelector('[data-real="econ.inflation"]').textContent, /%34,9.*2025/);
  await click('gov.setup.fill.empty');
  assert.match(box().querySelector('[data-real="econ.budget"]').textContent, /Resmi değeri yok/);
  await click('gov.setup.fill.game');
  assert.match(box().querySelector('[data-real="econ.budget"]').textContent, /oyun değeri/);
  await click('gov.setup.done');
  assert.deepEqual(sent(), [{ kind: 'gov:setup', list: [{ id: 'TUR', kind: 'real', currency: 'TRY', fill: true }] }]);
  assert.ok(S.govs.TUR.real.fill.includes('econ.budget'));
  assert.match(dom.toasts.textContent, /"Gerçek veri" ile başladı/);
});

test('hazir tipe gecince eski adimlar doner ve gonderilen eskisi gibidir', async () => {
  await open('TUR');
  await click('gov.profile.fragile');
  assert.ok(at('gov.setup.size.m') && at('gov.setup.tune.gdp.up'));
  await click('gov.setup.done');
  assert.deepEqual(sent()[0].list, [{ id: 'TUR', kind: 'fragile', size: 'm', currency: 'TRY' }]);
});

test('verisi olmayan ulkede secenek yok, nedeni yazar; kuru olmayan ulke dolarla kurulur ve soyler', async () => {
  await open('TWN');
  assert.equal(at('gov.profile.real'), null);
  assert.match(text(), /Bu ülke için resmi veri yok/);
  await shut();
  await open('PRK');
  assert.match(text(), /ülke dolarla kurulur/);
  await click('gov.setup.done');
  assert.equal(S.govs.PRK.currency, 'USD');
  assert.match(dom.toasts.textContent, /dolarla kuruldu/);
  for (const k of ['gdp', 'inflation']) assert.ok(dial(k).dataset.empty, k);
  assert.match(dial('budget').textContent, /oyun değeri/);
});

test('oyun tarihi 2015 oncesi: hazir tip secili, not yazar, gercek veri yine secilir', async () => {
  date('2014-12-31');
  await open('TUR');
  assert.equal(at('gov.profile.middle').getAttribute('aria-pressed'), 'true');
  assert.equal(at('gov.setup.size.m').getAttribute('aria-pressed'), 'true');
  assert.match(text(), /resmi veriler 2025 yılına ait/);
  await click('gov.profile.real');
  await click('gov.setup.done');
  assert.ok(S.govs.TUR.real);
});

test('Durum: kadranda yil, bos Kasa kendi yerinde; tek dokunusla oyun degeri, butun bos alanlar; geri al etiketleri', async () => {
  real([['TUR'], ['CHN']]);
  await open('TUR');
  const stats = () => box().querySelectorAll('.gov-dial').map((n) => n.dataset.stat);
  assert.deepEqual(stats().slice(0, 2), ['budget', 'stability']);
  assert.equal(dial('gdp').querySelector('.gov-src').textContent, '2025');
  assert.match(dial('budget').textContent, /Resmi değeri yok/);
  await click('gov.real.one.econ.budget');
  assert.deepEqual(sent().at(-1).list, [{ id: 'TUR', kind: 'real', fill: ['econ.budget'] }]);
  assert.equal(dial('budget').querySelector('.gov-src').textContent, 'oyun değeri');
  assert.equal(stepPair({ action: 'gov:setup', title: 'Türkiye', fields: last.log.fields })[0], 'Türkiye: oyun değeriyle dolduruldu');
  const n = Number(/\((\d+)\)/.exec(at('gov.real.fill').textContent)[1]);
  const was = S.govs.TUR.real.fill.length;
  await click('gov.real.fill');
  assert.equal(S.govs.TUR.real.fill.length - was, n, 'dugmedeki sayi dolan alan sayisidir');
  assert.equal(at('gov.real.fill'), null);
  await shut();
  await open('CHN');
  assert.match(dial('debtRatio').textContent, /yalnız dış borç biliniyor/);
  assert.equal(dial('debtRatio').querySelector('.gov-tone'), null);
});

test('Durum: toplam borcu yayimlanmayan ulkenin kasasi eksiye dusunce borc orani "iyi" demez, neyin bilindigini yazar', async () => {
  real([['DEU']]);
  assert.equal(S.govs.DEU.econ.debt, undefined);
  act('gov:update', { id: 'DEU', patch: { econ: { ...S.govs.DEU.econ, budget: -5e10 } } });
  sync();
  await open('DEU');
  assert.match(dial('debtRatio').textContent, /yalnız eksi kasa biliniyor/);
  assert.equal(dial('debtRatio').querySelector('.gov-tone'), null);
});

test('kaynak satiri: "Neden?" basinda ve "Tüm veriler"de; derece iki degerle; faizin turu; bos alan', async () => {
  real([['TUR']]);
  const RE = await import('../../public/js/gov-real-ui.js');
  const line = (k) => RE.sourceText(S.govs.TUR, k).replace(/\u00a0/g, ' ');
  assert.equal(line('econ.inflation'), 'Başlangıç: %34,9 · Dünya Bankası, 2025');
  assert.equal(line('econ.gdp'), 'Başlangıç: $1,6 Tn · Dünya Bankası, 2025');
  assert.equal(line('welfare.stability'), 'Başlangıç: Orta · Dünya Bankası puanı 50/100, 2025');
  assert.equal(line('health.cleanWater'), 'Başlangıç: Çok yüksek · Dünya Bankası, 2024 (nüfusun %96 kadarı)');
  assert.equal(line('econ.interestRate'), 'Başlangıç: %57,6 · mevduat faizi, Dünya Bankası, 2025');
  assert.equal(line('money.inc'), 'Başlangıç: GSYİH\'nin %33 kadarı · Dünya Bankası, 2023');
  assert.equal(line('econ.budget'), '');
  for (const k of Object.keys(S.govs.TUR.real.f)) assert.match(line(k), /^Başlangıç: \S.* · .*Dünya Bankası.* \d{4}/, k);
  await open('TUR');
  await click('gov.why.econ.inflation');
  assert.match(box().querySelector('[data-line="start"]').textContent, /^Başlangıç: %34,9/);
  modalRoot.lastElementChild.remove();
  await click('gov.tab.econ');
  assert.equal(box().querySelector('[data-src="econ.budget"]').textContent, 'Resmi değeri yok');
  assert.match(box().querySelector('[data-src="baseExpense"]').textContent, /GSYİH/);
});

test('eski kart: gecis penceresi degisecekleri gosterir, vazgecince bir sey yazilmaz; onay resmi alanlari yeniler', async () => {
  act('gov:update', { id: 'SYR', patch: { currency: 'SYP', econ: { gdp: 1e12, budget: 5e9 }, welfare: { stability: 'low' } } });
  sync();
  await open('SYR');
  assert.match(text(), /Bu ülkenin resmi verisi de var/);
  assert.equal(box().querySelector('[data-empty]'), null, 'eski kartin gorunumu degismez');
  const before = JSON.stringify(S.govs);
  await click('gov.real.switch');
  assert.match(box().querySelector('[data-line="econ.gdp"]').textContent, /GSYİH.*1\sTn.*→/);
  assert.match(text(), /Bağlı ekonomi kapalıysa açılır/);
  await click('real.cancel');
  assert.equal(JSON.stringify(S.govs), before);
  await click('gov.real.switch');
  await click('real.ok');
  assert.deepEqual(sent(), [{ kind: 'gov:setup', list: [{ id: 'SYR', kind: 'real', refresh: true }] }]);
  assert.equal(S.govs.SYR.econ.budget, 5e9);
  assert.ok(S.govs.SYR.real.f['econ.gdp'] && S.govs.SYR.model);
  assert.equal(stepPair({ action: 'gov:setup', title: 'Suriye', fields: last.log.fields })[0], 'Suriye: gerçek veriler yüklendi');
});

test('delege: yil ve kaynak gorunur, doldurma ve gecis yok; gizli ekonominin boslugu Dunya listesinden okunmaz', async () => {
  const p = act('party:create', { name: 'Türkiye', account: { username: 'turkiye', password: 'gizli-sifre' }, faction: {} });
  real([['TUR', { party: p.faction.id }], ['CHN']]);
  act('gov:update', { id: 'CHN', patch: { secret: ['econ'] } });
  viewer = S.profiles.find((x) => x.id === p.profile.id);
  sync();
  await open('TUR');
  assert.equal(dial('inflation').querySelector('.gov-src').textContent, '2025');
  assert.ok(at('gov.sources'));
  for (const f of ['gov.real.fill', 'gov.real.switch', 'gov.real.one.econ.budget']) assert.equal(at(f), null, f);
  assert.equal(box().querySelector('[data-empty]'), null);
  const rows = Object.fromEntries(W.worldCards(store.view()).map((e) => [e.owner, W.worldRow(e, {})]));
  assert.deepEqual(rows.TUR.blank, { budget: true });
  assert.equal(rows.CHN.blank, undefined);
});

test('gercek verilere gecis haber olmaz; sonraki istikrar degisikligi olur', () => {
  const row = (card) => [W.worldRow({ owner: 'SYR', raw: card, card }, { desk: true })];
  const real1 = { f: { 'welfare.stability': [5, 2025, 25] } };
  const a = W.worldNewsStep(null, row({ welfare: { stability: 'moderate' } }));
  const b = W.worldNewsStep(a.base, row({ welfare: { stability: 'none' }, real: real1 }));
  assert.deepEqual(b.lines, []);
  assert.equal(W.worldNewsStep(b.base, row({ welfare: { stability: 'low' }, real: real1 })).lines.length, 1);
  assert.deepEqual(W.worldNewsStep(b.base, row({ welfare: { stability: 'moderate' } })).lines, [], 'geri alinca da');
});

test('kaynaksiz kartta iz yok: realSource null, dunya satiri eskisi gibi', () => {
  assert.equal(M.realSource({ econ: { gdp: 1 } }, 'econ.gdp'), null);
  assert.equal(GD.srcTag({ econ: {} }, { key: 'gdp', section: 'econ', fieldKey: 'gdp' }), null);
  assert.deepEqual(M.realSource({ real: { f: { loans: [5, 2025, 16] } } }, 'calc.debtRatio'), { key: 'loans', raw: 5, year: 2025, no: 16 });
  assert.equal(M.realSource({ real: { f: { loans: [5, 2025, 16] } } }, 'econ.debt'), null);
  assert.equal(M.realSource({ econ: { debt: 100 }, real: { f: { loans: [5, 2025, 16] } } }, 'calc.debtRatio'), null, 'ic borcu masanin yazdigi ulkede oran resmi degil');
  // dis borcu merkezi yonetim borcunu asan ulkede ekrandaki oran dis borctandir
  const f = { 'econ.gdp': [100, 2025, 0], 'econ.debt': [3, 2024, 15], loans: [43, 2025, 16] };
  assert.equal(M.realSource({ real: { f } }, 'calc.debtRatio').key, 'loans');
  assert.equal(M.realSource({ real: { f: { ...f, loans: [2, 2025, 16] } } }, 'calc.debtRatio').key, 'econ.debt');
});
