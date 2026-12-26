// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 capraz inceleme r2: bir kriz oturumunu bastan sona oynarken bulunan
// kusurlar. Delege telefonda ay ozetini ilk ekranda gorur, kasasina neden para girip ciktigini okur; kalkan ulke soylenir; defter notu tek dilde;
// pencereler soyledikleriyle ayni sayiyi gosterir. GERCEK sunucu kurallari ve moduller; sahte olan yalniz soket ve sayfadir.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { ctx, dom, field, map, modalBox, modalRoot, net, store, ui, wait } from '../yardimcilar/v25-komutanlik-ortak.js';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';

const GD = await import('../../public/js/gov-dialog.js');
const M = await import('../../public/js/gov-model.js');
const NOTE = await import('../../public/js/eco-notify.js');
const WORLD = await import('../../public/js/world-panel.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');
const { FILL_CASH } = await import('../../shared/gov-real.js');

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const NAMES = { TUR: 'Türkiye', SYR: 'Suriye', IRQ: 'Irak' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, both: () => null, choices: () => [] });
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let trp = null;
let phone = false;
let LAND;
globalThis.matchMedia = (q) => ({ matches: phone && /max-width/.test(q), addEventListener() {}, removeEventListener() {} });
const run = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH });
const act = (kind, payload) => run(kind, payload).data;
const sync = (me = masa) => { const st = buildFullState(S); store.setState({ ...filterStateFor(st, me), ...(me === masa ? { profiles: st.profiles } : {}) }); };
const at = (f) => field(modalBox(), f);

before(async () => {
  globalThis.turf = createRequire(import.meta.url)('@turf/turf');
  const core = await import('../../public/js/countries-core.js');
  try { core.initCountries({ ...ctx(), ui, map }); } catch { /* L.canvas sahnede yok */ }
  LAND = await import('../../public/js/land-news.js');
});
beforeEach(async () => {
  for (let i = 0; i < 4 && modalRoot.childNodes.length; i++) { GD.closeGovDialog(); await wait(5); }
  modalRoot.replaceChildren();
  dom.toasts.replaceChildren();
  phone = false;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Doğu Krizi', admin: masa });
  net.sent.length = 0;
  net.answer = (kind, data) => { const r = act(kind, data); sync(); return r || {}; };
  trp = act('party:create', { name: 'Türkiye', color: '#2563eb', account: { username: 'tr47', password: 'Cok-Gizli-9173' }, faction: {} });
  act('session:update', { patch: { settings: { gameDate: '2026-03-01' } } });
  act('gov:setup', { list: [['TUR', FILL_CASH], ['SYR', FILL_CASH]].map(([id, fill]) => ({ id, kind: 'real', fill, party: id === 'TUR' ? trp.faction.id : null })) });
  sync();
  await GD.govDialogReady();
});
const delegate = () => S.profiles.find((p) => p.id === trp.profile.id);

test('delege: gelen, giden, kalan telefonda ve masaustunde kadranlardan ve uyarilardan once; masada yeri degismez', async () => {
  const order = async (me) => {
    sync(me);
    GD.openGovDialog('TUR');
    await wait(40);
    const panel = modalBox().querySelector('.gov-panel');
    const all = panel.querySelectorAll('.gov-net, .gov-dials');
    GD.closeGovDialog();
    await wait(10);
    return all.map((n) => (n.dataset.part === 'net' ? 'net' : 'dials'));
  };
  for (phone of [true, false]) {
    assert.deepEqual(await order(delegate()), ['net', 'dials']);
    assert.deepEqual(await order(masa), ['dials', 'net']);
  }
});

test('delegenin Ekonomi sekmesi: yapamayacagi isi soylemez; aylik net kisa adiyla', async () => {
  const text = async (me) => {
    sync(me);
    GD.openGovDialog('TUR');
    await wait(30);
    fire(at('gov.tab.econ'), 'click');
    await wait(10);
    const out = modalBox().textContent;
    GD.closeGovDialog();
    await wait(10);
    return out;
  };
  const mine = await text(delegate());
  assert.match(mine, /görebildiğiniz tesis yok/);
  assert.doesNotMatch(mine, /yeni tesis koyun|görünen tesisler ve taban/);
  assert.match(await text(masa), /yeni tesis koyun/);
});

test('defter notu okuyanin dilinde; masanin kendi notuna dokunulmaz', () => {
  assert.equal(M.ledgerText({ amount: -1, note: 'Afet yardımı / Disaster relief' }), 'Afet yardımı');
  assert.equal(M.ledgerText({ amount: -1, note: 'Toprak devri / Territory transfer: Suriye' }), 'Toprak devri: Suriye');
  assert.equal(M.ledgerText({ amount: -1, note: 'Birleşme / Merger: Suriye' }), 'Birleşme: Suriye');
  assert.equal(M.ledgerText({ amount: -1, note: 'Maaş / prim' }), 'Maaş / prim');
  // sunucunun yazdigi butun iki dilli notlar listede
  const notes = ['server/gov-join.js', 'server/ops-gov-ease.js', 'shared/gov-share.js'].map(read).join('\n').match(/[`']([A-ZÇĞİÖŞÜ][^`'$]* \/ [A-Z][^`'$:]*)/g).map((x) => x.slice(1));
  assert.ok(notes.length >= 4);
  for (const n of notes) assert.ok(!M.ledgerText({ amount: 1, note: n }).includes(' / '), n);
});

const nameOf = (id) => NAMES[id] || id;
const card = (more = {}) => ({ updatedAt: 1, currency: 'TRY', econ: { gdp: 1e12, budget: 1e10 }, ...more });
const state = (more = {}) => ({ session: { settings: { gameDate: '2026-01-15' } }, countries: {}, items: [], govs: { SYR: card() }, ...more });

test('kasa bildirimi nedenini soyler: hibe ve borc karsi ulkeyle, olay adiyla; toprak devrinde tekrar etmez', () => {
  const snap = (budget, ledger = []) => NOTE.econSnapshot(state({ govs: { SYR: card({ econ: { gdp: 1e12, budget }, ledger }) } }));
  const said = (d, row) => NOTE.econEventStep(snap(1e10), snap(1e10 + d, [row]), { nameOf }).cashText;
  const loan = (kind) => ({ date: '2026-01-15', amount: 5e9, loan: { k: 'hibe', kind, cur: 'USD', amt: 1e8, perUsd: 40, who: 'TUR' } });
  assert.match(said(5e9, loan('got')), /^Suriye kasasına .* girdi \(Hibe alındı: Türkiye\)$/);
  assert.match(said(5e9, loan('take')), / girdi \(Borç alındı: Türkiye\)$/);
  assert.match(said(-5e9, { date: '2026-01-15', amount: -5e9, note: 'Afet yardımı / Disaster relief' }), / çıktı \(Afet yardımı\)$/);
  assert.match(said(-5e9, { date: '2026-01-15', amount: -5e9, note: 'Toprak devri / Territory transfer: Irak' }), / çıktı$/);
});

test('tarih ozeti: yuksek enflasyonda bir ayda "GSYİH +%3" yazmaz, yillik buyumeyi yazar; dis faizin odendigi anlasilir', () => {
  const snap = (gameDate, econ, ledger = []) => NOTE.econSnapshot(state({ session: { settings: { gameDate } }, govs: { SYR: card({ econ, ledger }) } }));
  const step = (a, b, rows) => NOTE.econEventStep(snap('2026-01-15', a), snap('2026-02-15', b, rows), { nameOf }).dateText;
  const text = step({ gdp: 1e12, gdpGrowth: 3.6, budget: 1e10 }, { gdp: 1.029e12, gdpGrowth: 3.6, budget: 1.2e10 }, [{ date: '2026-02-15', amount: 2e9, days: 31, src: { inc: 5e9, exp: 2e9, fxi: 1e9 } }]);
  assert.match(text, /ekonomi büyüyor \(yıllık %3,6\)/);
  assert.doesNotMatch(text, /GSYİH/);
  assert.match(text, /arttı \(.*1\sMr dış faiz ödendi\)/);
  assert.match(step({ gdp: 1e12, gdpGrowth: 3.6, budget: 1e10 }, { gdp: 1.003e12, gdpGrowth: 3.6, budget: 1e10 }), /GSYİH \+%0,3/);
});

test('toprak haberi: kalkan ulke adiyla; birden cok yeni ulke tek cumlede; karti gizlenen ulke "kalkti" sayilmaz', async () => {
  const st = (id, title) => ({ id, type: 'polygon', kind: 'state', title });
  const two = [st('i_yeni000001', 'Güney'), st('i_yeni000002', 'Kuzey')];
  const govs = { SYR: card(), i_yeni000001: card(), i_yeni000002: card() };
  const a = NOTE.landSnapshot(state({ items: two, govs }));
  const b = NOTE.landSnapshot(state());
  assert.deepEqual(NOTE.landDiff(a, b).gone, ['Güney', 'Kuzey']);
  assert.equal(NOTE.landDiff(a, NOTE.landSnapshot(state({ items: two, govs: { SYR: card() } }))), null);
  assert.match(LAND.landLines(NOTE.landDiff(a, b)).map((x) => x.text).join('|'), /^Haritadan kalktı: Güney, Kuzey$/);
  await LAND.tellLand(NOTE.landDiff(a, b));
  assert.match(dom.toasts.textContent, /Haritadan kalktı: Güney, Kuzey/);
  assert.doesNotMatch(dom.toasts.textContent, /Haritada göster/, 'gidilecek yer yok');
  dom.toasts.replaceChildren();
  const seen = [];
  await LAND.tellLand(NOTE.landDiff(b, a), { remember: (l) => seen.push(...l) });
  assert.equal(dom.toasts.textContent.match(/Haritada yeni/g).length, 1);
  assert.match(dom.toasts.textContent, /Haritada yeni ülkeler: /);
  assert.equal(seen.length, 2, 'haber bandinda ulke basina bir satir');
});

test('Dunya haberleri: silinip geri alinan yeni ulke bir kez yazar, silinen ulke "yeni" diye kalmaz', async () => {
  const upd = new FakeEl('div');
  upd.id = 'panel-updates';
  const head = new FakeEl('div');
  head.className = 'pane-head';
  upd.append(head);
  dom.body.append(upd);
  try { localStorage.setItem('nomos.worldOpen', '1'); } catch { /* yok */ }
  WORLD.initWorldPanel({ store });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  const patch = () => {
    const st = filterStateFor(buildFullState(S), masa);
    const ids = new Set([...Object.keys(store.raw.govs || {}), ...Object.keys(st.govs)]);
    store.applyPatch({ items: { upsert: st.items, remove: (store.raw.items || []).filter((i) => !st.items.some((x) => x.id === i.id)).map((i) => i.id) },
      govs: { upsert: Object.entries(st.govs).map(([id, g]) => ({ ...g, id })), remove: [...ids].filter((id) => !st.govs[id]) } });
    WORLD.flushWorld();
  };
  const news = () => upd.querySelectorAll('.wld-news-item').map((n) => n.textContent).filter((x) => /yeni bir ülke/.test(x));
  sync();
  WORLD.flushWorld();
  const id = act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Güney', geometry: { type: 'Polygon', coordinates: [[[38, 34], [39, 34], [39, 35], [38, 35], [38, 34]]] } } }).item.id;
  act('gov:update', { id, patch: { currency: 'TRY', econ: { gdp: 1e9 } } });
  patch();
  assert.equal(news().length, 1);
  const [items, govs] = [S.items, S.govs];
  S.items = items.filter((x) => x.id !== id);
  S.govs = Object.fromEntries(Object.entries(govs).filter(([k]) => k !== id));
  patch();
  assert.equal(news().length, 0);
  S.items = items;
  S.govs = govs;
  patch();
  assert.equal(news().length, 1);
  upd.remove();
});

test('borc verme penceresi: faizsiz ve vadesiz borcun geri donmeyecegini yazar', async () => {
  GD.openGovDialog('TUR');
  await wait(30);
  fire(at('gov.pay'), 'click');
  for (let i = 0; i < 40 && !at('gov.pay.ok'); i++) await wait(10);
  const sel = at('gov.pay.other');
  sel.value = 'SYR';
  fire(sel, 'change');
  fire(at('gov.pay.mode.loan'), 'click');
  const owes = () => modalBox().querySelector('[data-part="owes"]').textContent;
  assert.equal(owes(), 'Borçlu Suriye, alacaklı Türkiye. Vade yok: para kendiliğinden geri ödenmez.');
  fire(at('gov.pay.rate.5'), 'click');
  fire(at('gov.pay.due.1'), 'click');
  assert.equal(owes(), 'Borçlu Suriye, alacaklı Türkiye. Faiz her ay kendiliğinden ödenir. Para vadesinde kendiliğinden geri ödenir.');
});

test('gunluk: para gonderme satiri turu ve tutari, tarih satiri yeni tarihi yazar; eski kayit oldugu gibi', async () => {
  const LOG = await import('../../public/js/panels/log.js');
  const pay = run('gov:pay', { from: 'TUR', to: 'SYR', amount: 1.5e9, cur: 'USD', mode: 'loan', rate: 5 }).log;
  assert.equal(pay.title, 'Türkiye → Suriye, 1,5 Mr USD');
  assert.equal(pay.titleEn.split(', ')[1], '1.5bn USD');
  assert.match(LOG.actionLabel('gov:pay', pay), /borç verdi/);
  assert.match(LOG.actionLabel('gov:pay', { ...pay, fields: ['grant'] }), /hibe verdi/);
  assert.equal(run('gov:pay', { from: 'TUR', to: 'SYR', amount: 900, cur: 'TRY', mode: 'grant' }).log.title, 'Türkiye → Suriye, 900 TRY');
  assert.equal(run('session:update', { patch: { settings: { gameDate: '2026-04-01' } } }).log.title, '01/04/2026');
  assert.equal(run('session:update', { patch: { settings: { gameDate: '2026-05-01', conditions: { time: 'night' } } } }).log.title, 'Doğu Krizi');
  assert.match(read('public/js/panels/log.js'), /settingsChangeDetail\(tag\) : \/\^\\d\\d\\\/\\d\\d\\\/\\d\{4\}\$\/\.test\(e\.title\) \? e\.title : ''/, 'eski kayitta oturum adi yazilmaz');
});

test('teslim alma penceresi yaralilari ayri soyler; esir bolumunun sayisi kapaliyken de okunur', async () => {
  const PR = await import('../../public/js/prisoners-ui.js');
  const WAR = read('public/js/panels/war.js');
  const layer = act('layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } }).layer.id;
  const foe = act('party:create', { name: 'Suriye', color: '#7c2d12', account: null, faction: {} }).faction.id;
  const type = act('unitType:create', { unitType: { name: 'Piyade', category: 'infantry' } }).unitType.id;
  const id = act('item:create', { item: { type: 'marker', layerId: layer, title: 'Kale 1', icon: { key: 'zm:infantry' }, factionId: foe, forces: [{ typeId: type, count: 1900 }], geometry: { type: 'Point', coordinates: [37, 36] } } }).item.id;
  const said = async () => {
    sync();
    PR.surrenderDialog(id);
    await wait(40);
    const out = at('yield.count').textContent;
    modalRoot.replaceChildren();
    return out;
  };
  assert.match(await said(), /^Türkiye tarafının esir defterine 1\.900 esir yazılır\.$/);
  act('item:update', { id, patch: { recovering: [{ typeId: type, count: 1300 }] } });
  assert.match(await said(), /3\.200 esir yazılır\. \(1\.300 yaralı dahil\)$/);
  assert.match(WAR, /const held = list\.reduce\(\(n, f\) => n \+ heldTotal\(f\), 0\);/);
});

test('komutanliga bagla: tek komutanlik hazir secili; iki tane varsa ya da birlik baska yere bagliysa secilmez', async () => {
  const CD = await import('../../public/js/command-dialog.js');
  const layer = act('layer:create', { layer: { name: 'K', visibility: { mode: 'public' } } }).layer.id;
  const fid = trp.faction.id;
  let n = 0;
  const hq = (title) => act('command:create', { item: { type: 'marker', layerId: layer, title, icon: { key: 'zm:hq' }, factionId: fid, geometry: { type: 'Point', coordinates: [30 + (n += 1), 40] } }, level: 'army', title }).id;
  const unit = act('item:create', { item: { type: 'marker', layerId: layer, title: 'Tank 1', icon: { key: 'zm:armor' }, factionId: fid, geometry: { type: 'Point', coordinates: [30, 39] } } }).item.id;
  const picked = async () => {
    sync();
    CD.openAttachDialog([unit]);
    await wait(40);
    const out = modalBox().querySelectorAll('input[type=radio]').filter((x) => x.checked).length;
    const off = field(modalBox(), 'attach.go').disabled;
    modalRoot.replaceChildren();
    return [out, off];
  };
  const first = hq('1. Ordu');
  assert.deepEqual(await picked(), [1, false]);
  hq('2. Ordu');
  assert.deepEqual(await picked(), [0, true]);
  act('command:assign', { ids: [unit], commandId: first });
  assert.deepEqual(await picked(), [0, true]);
});

test('coklu secim: ulke "alan" diye sayilmaz; durum cubugu acik panelin altina girmez', async () => {
  const P = await import('../../public/js/panels/multisel-panel.js');
  const st = { type: 'polygon', kind: 'state' };
  assert.equal(P.kindSummary([st, st, { type: 'polygon' }, { type: 'marker' }]), '1 ikon, 2 ülke, 1 alan');
  for (const [file, cls] of [['public/css/multisel.css', 'zm-multi-addbar'], ['public/css/units.css', 'zm-pickbar']]) {
    const css = read(file);
    assert.match(css, new RegExp(`zm-sf-right:not\\(#zm-pad\\) #map-wrap > \\.${cls} \\{ left: calc\\(50% - 186px\\); max-width: calc\\(100% - 404px\\); \\}`));
    assert.match(css, new RegExp(`\\.${cls} \\{ left: 8px; max-width: none; \\}`), 'telefonda dar kalmaz');
  }
});

test('sozler: savas penceresi isgalin neden sayilmadigini, cizim ipucu ne yapilacagini soyler; "Yeni ülke kur" alici listesi acmaz', async () => {
  assert.match(read('public/js/battle.js'), /rağmen simüle et[^\n]*\n[^\n]*Kuşatma yalnız düşman taraflar arasında sayılır/);
  const draw = read('public/js/draw.js');
  assert.match(draw, /firstVertex: 'İlk noktayı koymak için tıklayın'/);
  assert.match(draw, /setLang\('tr', \{ tooltips: plain \}, 'tr'\)/, 'oteki metinler Turkce kalir');
  const FORCES = await import('../../public/js/panels/forces.js');
  assert.doesNotMatch(FORCES.shakenHint(), /Yanı kırılmadan/);
  const pt = read('public/js/province-transfer-ui.js');
  assert.match(pt, /const toWhom = opts\.fresh \? second : el\('section\.zm-pt-to'/);
  assert.match(pt, /opts\.fresh \? \(codes\.length \? t\('Kur: \{n\} il → \{to\}'/);
  const { provinceTypeName } = await import('../../public/js/admin1.js');
  assert.equal(provinceTypeName({ properties: { typeEn: 'Municipality|Governarate' } }, 'en'), 'Municipality');
});
