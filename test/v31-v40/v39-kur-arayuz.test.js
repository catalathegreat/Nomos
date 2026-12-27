// Nomos: kurgusal Model BM kriz haritasi. SPEC-v39 7.6 ve 13 Asama 2 U3: kur tahtasi (Dunya bolumunde "Kurlar" sekmesi),
// cevirici, cift ayari, "Kuru belirle" (sessiz ayar) ile "Kur soku" (ekonomiyi sarsar) ayrimi (ana oturum karari K-B), "kur yok"
// satiri, salt okunur delege tahtasi, Dunya karolarinda "≈ $" satiri ve dolar karsiligiyla siralama, yan panelde ve tesis panelinde
// birimli para, para cipinin acilir penceresi, tarih ilerleme ozeti ve kur bildirimi. GERCEK sunucu kurallariyla (server/ops.js
// applyOp); sahte olan yalniz soket ve sayfadir (v25-komutanlik-ortak.js sahnesi). Butun kurlar ve tutarlar komitenin kurgusudur.
// Zararsiz egitim yazilimi testi.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fire, FakeEl } from '../yardimcilar/v18-panel-sahte-dom.js';
import { dom, field, net, store, wait } from '../yardimcilar/v25-komutanlik-ortak.js';

const GD = await import('../../public/js/gov-dialog.js');
const W = await import('../../public/js/world-panel.js');
const FX = await import('../../public/js/fx-panel.js');
const GC = await import('../../public/js/panels/gov-card.js');
const EI = await import('../../public/js/panels/economy-item.js');
const NOTE = await import('../../public/js/eco-notify.js');
const { op } = await import('../../public/js/api.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { buildFullState } = await import('../../server/realtime.js');
const { filterStateFor } = await import('../../shared/visibility.js');

const NAMES = { TUR: 'Türkiye', USA: 'Amerika', BWA: 'Botsvana', MDG: 'Madagaskar', ZAF: 'Güney Afrika' };
GD.setGovNames({ nameOf: (c) => NAMES[c] || c, choices: () => [] });
assert.equal(await FX.loadFxLib(), true, 'para listesi ve kur modulu yuklendi');

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
let S = null;
let masa = null;
let viewer = null;
let A = null;
let L = '';
const act = (kind, payload = {}) => applyOp(S, masa, { kind, ...payload }, { passHash: HASH }).data;
const viewFor = () => {
  const st = buildFullState(S);
  const me = viewer ? S.profiles.find((p) => p.id === viewer) : masa;
  return { ...filterStateFor(st, me), ...(viewer ? {} : { profiles: st.profiles }) };
};
const sync = () => store.setState(viewFor());
// Sunucunun yamasi gibi (tam durum degil): oturum ayarlari ve butun kartlar
const patchAll = () => {
  const v = viewFor();
  store.applyPatch({ session: v.session, govs: { upsert: Object.entries(v.govs || {}).map(([id, g]) => ({ ...g, id })) } });
};
const fxOps = () => net.sent.filter((x) => x.kind === 'fx:update');
const click = (n, props = {}) => { assert.ok(n, 'dugum yok'); fire(n, 'click', props); };
const choose = (n, value) => { assert.ok(n, 'dugum yok'); n.value = value; fire(n, 'change'); };
const typeIn = (n, value) => { assert.ok(n, 'dugum yok'); n.value = value; fire(n, 'input'); };
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
const rates = () => (S.settings && S.settings.fx && S.settings.fx.rates) || {};
// Intl kisa yazimi bosluk yerine bolunmez bosluk koyar ("12 Mn"): karsilastirmada duz bosluk
const N = (x) => String(x).replace(/[\u00a0\u202f]/g, ' ');
const txt = (n) => N(n.textContent);

// Gelismeler paneli (panels/updates.js'in kurdugu basligin yerine sahte baslik)
const upd = new FakeEl('div');
upd.id = 'panel-updates';
const updHead = new FakeEl('div');
updHead.className = 'pane-head zm-pane-head upd-head';
upd.append(updHead);
dom.body.append(upd);
W.setWorldFocus(() => {});
W.initWorldPanel({ store });
await W.loadBoard(); // kur tahtasi ilk acilista iner (SPEC-v44 3.4)
NOTE.initEcoNotify({ store });
const leftTabs = [];
store.on('openLeftTab', (k) => leftTabs.push(k));

const section = () => upd.querySelector('.wld-section');
const board = () => section().querySelector('.fx-board');
const inBoard = (f) => field(board(), f);
const rowOf = (code) => board().querySelectorAll('.fx-row').find((n) => n.dataset.code === code) || null;
const cardOf = (o) => section().querySelectorAll('.wld-card').find((n) => n.dataset.owner === o) || null;
const openBoard = () => { W.flushWorld(); click(field(section(), 'fx.tab')); FX.paintFx(); };
const toastTexts = () => dom.toasts.children.map((n) => txt(n));

beforeEach(async () => {
  await FX.flushFxWrites();
  viewer = null;
  masa = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  S = newSessionData({ name: 'Deneme', admin: masa });
  L = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer.id;
  A = act('party:create', { name: 'Kuzey', color: '#2563eb', account: { username: 'ukuzey', password: 'Cok-Gizli-9173' }, faction: {} });
  act('session:update', { patch: { settings: { gameDate: '2026-02-28' } } });
  try { localStorage.removeItem('nomos.worldSort'); localStorage.setItem('nomos.worldOpen', '1'); localStorage.removeItem('nomos.worldTab'); } catch { /* yok */ }
  store.reset();
  sync();
  store.setConnected(true);
  store.setTool('select');
  net.sent.length = 0;
  dom.toasts.replaceChildren();
  leftTabs.length = 0;
  net.answer = (kind, data) => {
    try {
      const r = applyOp(S, viewer ? S.profiles.find((p) => p.id === viewer) : masa, { kind, ...data }, { passHash: HASH });
      sync();
      return r.data || {};
    } catch (e) {
      return { error: e.message, errorEn: e.messageEn || e.message };
    }
  };
  FX.resetFxBoard();
  W.setWorldTab('countries');
  localStorage.removeItem('nomos.worldTab');
  W.flushWorld();
});

// Turkiye: TRY (tohum 49,001, sonra senaryo kuru 40), kasa 1 Mr, 100.000 USD borc %6 (4.8 ornegi)
function turkey() {
  act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e9, gdp: 4e12 }, welfare: { stability: 'moderate' }, baseIncome: 1e8, baseExpense: 9e7 } });
  act('fx:update', { rates: { TRY: 40 } });
  act('fx:update', { rebase: 'TRY' }); // senaryo kuru denge (K-B oncesi sunucuda da sok payi sifir)
  act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 100000, rate: 6 } });
}

// ---------------------------------------------------------------- saf yardimcilar

test('saf: birimli para (simge onde ya da arkada), isaretli tutar, dolar karsiligi, kur yazimi (1 den buyuk yon), deger degisimi, sok birlestirme', () => {
  const fx = { rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-02-28', was: 40 }, EUR: { perUsd: 0.92 }, MGA: { perUsd: 4370 } }, custom: [{ code: 'QZB', name: 'Zorbi', symbol: 'Z' }] };
  assert.equal(N(FX.moneyLabel(12000000, 'TRY', fx)), '₺12 Mn');
  assert.equal(N(FX.moneyLabel(-300, 'TRY', fx)), '-₺300');
  assert.equal(N(FX.moneyLabel(1500, 'MGA', fx)), '1.500 Ar', 'harfli simge arkada');
  assert.equal(N(FX.moneyLabel(1500, 'Pula', fx)), '1.500 Pula', 'eski serbest ad oldugu gibi');
  assert.equal(N(FX.moneyLabel(1500, 'QZB', fx)), 'Z1.500', 'kurgusal paranin simgesi');
  assert.equal(N(FX.moneyLabel(1500, 'KPW', fx)), '1.500 KPW', 'simgesiz kod arkada');
  assert.equal(N(FX.moneyLabel(1500, '', fx)), '1.500');
  assert.equal(N(FX.signedLabel(1200, 'TRY', fx)), '+₺1.200');
  assert.equal(N(FX.signedLabel(-25000, 'USD', fx)), '-$25.000');
  assert.equal(FX.toUsd(5e6, 'TRY', fx), 100000);
  assert.equal(FX.toUsd(5e6, 'Pula', fx), null, 'eski adin kuru yok');
  assert.equal(N(FX.usdHint(5e6, 'TRY', fx)), '≈ $100.000'); // SPEC-v39 Asama 4 incelemesi: bir milyonun alti tam yazilir ("B" Bin mi milyar mi belli degildi)
  assert.equal(N(FX.usdHint(5e6, 'USD', fx)), '', 'dolarin karsiligi yazilmaz');
  assert.equal(N(FX.usdHint(5e6, 'XDR', fx)), '', 'kur yok');
  assert.equal(FX.rateText('TRY', fx), '1 $ = 50 ₺');
  assert.equal(FX.rateText('EUR', fx), '1 € = 1,087 $', 'sayi 1 den buyuk kalacak yon');
  assert.equal(FX.inverseText('TRY', fx), '1 ₺ = 0,02 $');
  assert.equal(FX.rateText('XDR', fx), '');
  assert.equal(FX.valueChange(fx, 'TRY'), -20, '40 → 50: para %20 deger kaybetti');
  assert.equal(FX.valueChange(fx, 'EUR'), null, 'onceki kur yok');
  assert.equal(Math.round(FX.mergeShock(-10, -10) * 1e6) / 1e6, -19);
  assert.equal(FX.mergeShock(-20, 25), 0);
});

test('saf: dis borc yuku etkisi (kartin parasi ya da kalemin parasi oynar), komitede kullanilan paralar ustte', () => {
  turkey();
  act('gov:update', { id: 'BWA', patch: { currency: 'BWP', econ: { budget: 5 } } });
  act('gov:loan', { id: 'BWA', action: 'record', loan: { cur: 'TRY', amount: 1000 } });
  const fx0 = S.settings.fx;
  const fx1 = { ...fx0, rates: { ...fx0.rates, TRY: { perUsd: 50 } } };
  const hit = FX.debtImpact(S.govs, fx0, fx1);
  assert.deepEqual(hit.map((x) => [x.owner, Math.round(x.pct * 10) / 10]), [['TUR', 25], ['BWA', -20]], 'TRY deger kaybedince Turkiyenin dolar borcu artar, Botsvananin lira borcu azalir');
  const rows = FX.boardRows(buildFullState(S), S.settings.fx);
  assert.deepEqual(rows.slice(0, 3).map((r) => [r.code, r.users.length, r.loans]), [['BWP', 1, 0], ['TRY', 1, 1], ['USD', 0, 1]].sort((a, b) => b[1] - a[1] || b[2] - a[2] || a[0].localeCompare(b[0])));
  assert.equal(rows.find((r) => r.code === 'USD').base, true, 'USD taban para satiri');
});

// ---------------------------------------------------------------- kur tahtasi

test('7.6: Dunya bolumunde Kurlar sekmesi; satir kur, ters yon, kullanan ulke ve kalem, kaynak notu; K-B iki eylem ve farki tek cumle', () => {
  turkey();
  sync();
  W.flushWorld();
  assert.ok(section().querySelector('.wld-card'), 'once Ulkeler sekmesi');
  openBoard();
  assert.equal(field(section(), 'fx.tab').getAttribute('aria-selected'), 'true');
  assert.equal(section().querySelector('.wld-card'), null, 'Kurlar sekmesinde karo yok');
  assert.equal(localStorage.getItem('nomos.worldTab'), 'fx', 'secim hatirlanir');
  const row = rowOf('TRY');
  assert.ok(row, 'TRY satiri');
  assert.match(txt(row), /Türk lirası/);
  assert.match(txt(row), /1 \$ = 40 ₺/);
  assert.match(txt(row), /Kullanan: 1 ülke$/);
  assert.match(txt(rowOf('USD')), /Taban para.*Kullanan: 1 borç kalemi/);
  assert.match(txt(row), /önce 49/, 'tohumdan sonra senaryo kuru: onceki deger');
  assert.match(txt(board().querySelector('.fx-src')), /U\.S\. Treasury.*30\/09\/2026.*komitenin kurgusudur/);
  // satir acilir: ters yon, iki eylem ve fark cumlesi
  click(inBoard('fx.row.TRY'));
  assert.equal(inBoard('fx.row.TRY').getAttribute('aria-expanded'), 'true');
  assert.match(txt(rowOf('TRY')), /1 ₺ = 0,025 \$/);
  assert.match(txt(rowOf('TRY')), /Türkiye/);
  assert.ok(inBoard('fx.rate.TRY.up') && inBoard('fx.rate.TRY.down') && inBoard('fx.rate.TRY.exact'), 'Kuru belirle');
  for (const p of [-20, -10, -5, 5, 10, 20]) assert.ok(inBoard(`fx.shock.TRY.${p}`), `sok ${p}`);
  assert.ok(inBoard('fx.shock.TRY.custom'), 'ozel sok');
  assert.match(txt(rowOf('TRY')), /Kuru belirle/);
  assert.match(txt(rowOf('TRY')), /Kur şoku/);
  assert.match(txt(board().querySelector('.fx-howto')), /ekonomi sarsılmaz.*enflasyon, ihracat ve ithalat/);
  // sok ipucu etkiyi tiklamadan once soyler
  assert.match(N(inBoard('fx.shock.TRY.-20').getAttribute('title')), /1 \$ = 50 ₺.*Türkiye dış borcu \+%25/);
  assert.equal(inBoard('fx.shock.USD.-20'), null, 'USD satirinda sok yok');
});

test('7.6: sok dugmesi tek fx:update (600 ms birlestirme), gosterim degisir; Yeni denge; kuru belirle adimlari ve kalem tek rates istegi', async () => {
  turkey();
  sync();
  openBoard();
  click(inBoard('fx.row.TRY'));
  click(inBoard('fx.shock.TRY.-20'));
  assert.equal(fxOps().length, 0, 'birlestirme penceresi');
  assert.match(txt(rowOf('TRY')), /1 \$ = 50 ₺/, 'bekleyen deger hemen gorunur');
  await FX.flushFxWrites();
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', shock: { code: 'TRY', pct: -20 } }]);
  assert.equal(rates().TRY.perUsd, 50);
  FX.paintFx();
  assert.match(txt(rowOf('TRY')), /1 \$ = 50 ₺/);
  assert.match(txt(rowOf('TRY')), /▼.*%20.*önce 40/);
  assert.match(txt(rowOf('TRY')), /Şok payı: değer kaybı %20/);
  // iki tik tek istek: -10, -10 = -19
  net.sent.length = 0;
  click(inBoard('fx.shock.TRY.-10'));
  click(inBoard('fx.shock.TRY.-10'));
  await FX.flushFxWrites();
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', shock: { code: 'TRY', pct: -19 } }]);
  // Yeni denge: sok payi sifirlanir
  net.sent.length = 0;
  FX.paintFx();
  click(inBoard('fx.ref.TRY'));
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', rebase: 'TRY' }]);
  FX.paintFx();
  assert.equal(inBoard('fx.ref.TRY'), null, 'sok yok: Yeni denge yok');
  // Kuru belirle: iki adim tek rates istegi (sessiz ayar)
  net.sent.length = 0;
  const before = rates().TRY.perUsd;
  click(inBoard('fx.rate.TRY.up'));
  click(inBoard('fx.rate.TRY.up'));
  await FX.flushFxWrites();
  await wait(5);
  assert.equal(fxOps().length, 1);
  assert.deepEqual(Object.keys(fxOps()[0]), ['kind', 'rates']);
  assert.ok(fxOps()[0].rates.TRY > before && fxOps()[0].rates.TRY < before * 1.03, 'iki kucuk adim');
  // kalem: kesin sayi
  net.sent.length = 0;
  FX.paintFx();
  click(inBoard('fx.rate.TRY.exact'));
  typeIn(inBoard('fx.rate.TRY.input'), '45,5');
  click(inBoard('fx.rate.TRY.ok'));
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', rates: { TRY: 45.5 } }]);
  // sayi olmayan yazi gonderilmez
  net.sent.length = 0;
  FX.paintFx();
  click(inBoard('fx.rate.TRY.exact'));
  typeIn(inBoard('fx.rate.TRY.input'), 'çok');
  click(inBoard('fx.rate.TRY.ok'));
  await wait(5);
  assert.equal(fxOps().length, 0);
  assert.match(txt(rowOf('TRY')), /Yalnız sayı/);
});

test('7.6: ozel sok, euro satirinda ters yon (1 € = x $) ve cift ayari "1 A = x B"', async () => {
  turkey();
  act('gov:update', { id: 'ZAF', patch: { currency: 'EUR', econ: { budget: 5 } } });
  sync();
  openBoard();
  click(inBoard('fx.row.TRY'));
  click(inBoard('fx.shock.TRY.custom'));
  typeIn(inBoard('fx.shock.TRY.input'), '-15');
  click(inBoard('fx.shock.TRY.ok'));
  await FX.flushFxWrites();
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', shock: { code: 'TRY', pct: -15 } }]);
  // euro: 1 € = x $; adim gosterilen sayiyi buyutur (euro deger kazanir, perUsd kuculur)
  net.sent.length = 0;
  FX.paintFx();
  assert.match(txt(rowOf('EUR')), /1 € = 1,135 \$/);
  click(inBoard('fx.row.EUR'));
  click(inBoard('fx.rate.EUR.up'));
  await FX.flushFxWrites();
  await wait(5);
  assert.ok(fxOps()[0].rates.EUR < 0.881, 'euro deger kazandi');
  // cift ayari: 1 TRY = x EUR, soldaki para oynar
  net.sent.length = 0;
  FX.paintFx();
  choose(inBoard('fx.pair.a'), 'TRY');
  choose(inBoard('fx.pair.b'), 'EUR');
  assert.match(txt(board().querySelector('.fx-pair')), /Soldaki para oynar/);
  typeIn(inBoard('fx.pair.x'), '0,02');
  click(inBoard('fx.pair.ok'));
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', pair: { a: 'TRY', b: 'EUR', x: 0.02 } }]);
  const p = rates();
  assert.ok(Math.abs(p.EUR.perUsd / p.TRY.perUsd - 0.02) < 1e-6, 'sunucu A yi cozdu');
});

test('7.6: cevirici herkes icin (yazmaz): tutar, iki para, yer degistir; kur yoksa yazar', () => {
  turkey();
  sync();
  openBoard();
  typeIn(inBoard('fx.conv.amount'), '100.000');
  choose(inBoard('fx.conv.from'), 'USD');
  choose(inBoard('fx.conv.to'), 'TRY');
  assert.equal(txt(inBoard('fx.conv.out')), '= ₺4.000.000');
  click(inBoard('fx.conv.swap'));
  assert.equal(inBoard('fx.conv.from').value, 'TRY');
  assert.equal(txt(inBoard('fx.conv.out')), '= $2.500');
  click(inBoard('fx.conv.chip.1000000'));
  assert.equal(txt(inBoard('fx.conv.out')), '= $25.000');
  assert.equal(fxOps().length, 0, 'cevirici yazmaz');
});

test('7.6: kur yok satiri: Kriz Masasina "Kur belirle" (1 $ = x), delegeye yalniz yazi; para ekleme tohumla', async () => {
  turkey();
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'XDR', amount: 5000000 } });
  sync();
  openBoard();
  const row = rowOf('XDR');
  assert.ok(row, 'kuru olmayan kullanilan para');
  assert.match(txt(row), /kur yok/);
  click(inBoard('fx.set.XDR'));
  typeIn(inBoard('fx.rate.XDR.input'), '0,75');
  click(inBoard('fx.rate.XDR.ok'));
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', rates: { XDR: 0.75 } }]);
  // para ekle: gomulu baslangic kuruyla tek istek
  net.sent.length = 0;
  FX.paintFx();
  choose(inBoard('fx.add'), 'MGA');
  await wait(5);
  assert.deepEqual(fxOps(), [{ kind: 'fx:update', rates: { MGA: 4370 } }]);
});

test('7.6: resmi sabit kur bagi (K-E) satirda not olarak; baslangic kuru bagdan', () => {
  act('gov:update', { id: 'PAN', patch: { currency: 'PAB', econ: { budget: 5 } } });
  sync();
  openBoard();
  assert.match(txt(rowOf('PAB')), /1 \$ = 1 B\/\./);
  click(inBoard('fx.row.PAB'));
  assert.match(txt(rowOf('PAB')), /Resmi sabit kur bağı: 1 PAB = 1 USD\. Başlangıç kuru bu bağdan/);
});

test('7.6: delege ve gozlemci tahtayi salt okunur gorur: kur ve kullanan var; belirle, sok, cift ayari, para ekleme yok; cevirici var', () => {
  turkey();
  act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'XDR', amount: 5000000 } });
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  viewer = A.profile.id;
  sync();
  openBoard();
  assert.match(txt(rowOf('TRY')), /1 \$ = 50 ₺/);
  click(inBoard('fx.row.TRY'));
  assert.match(txt(rowOf('TRY')), /1 ₺ = 0,02 \$/);
  for (const sel of ['[data-field^="fx.shock"]', '[data-field^="fx.rate"]', '[data-field^="fx.pair"]', '[data-field="fx.add"]', '[data-field^="fx.ref"]', '[data-field^="fx.set"]']) {
    assert.equal(board().querySelector(sel), null, `salt okunur: ${sel}`);
  }
  assert.match(txt(rowOf('XDR')), /kur yok/);
  assert.equal(board().querySelector('.fx-howto'), null, 'eylem anlatimi yalniz Kriz Masasinda');
  assert.ok(inBoard('fx.conv.amount'), 'cevirici herkese');
});

test('7.6: openFxBoard(kod) ve store "openFx": Gelismeler sekmesi, Dunya bolumu acik, Kurlar sekmesi, satir acik', () => {
  turkey();
  localStorage.setItem('nomos.worldOpen', '0');
  sync();
  W.flushWorld();
  assert.equal(section().querySelector('.fx-board'), null);
  FX.openFxBoard('TRY');
  assert.deepEqual(leftTabs, ['updates']);
  assert.equal(field(section(), 'world.toggle').getAttribute('aria-expanded'), 'true');
  assert.equal(field(section(), 'fx.tab').getAttribute('aria-selected'), 'true');
  assert.equal(inBoard('fx.row.TRY').getAttribute('aria-expanded'), 'true');
  // sekme Ulkeler'e donunce olay yine acar
  click(field(section(), 'world.tab.countries'));
  assert.ok(section().querySelector('.wld-card'));
  store.emit('openFx', 'TRY');
  assert.equal(field(section(), 'fx.tab').getAttribute('aria-selected'), 'true');
});

// ---------------------------------------------------------------- Dunya karolari

test('Dunya karolari: birimli para (simge), "≈ $" ikinci satir, kasa ve GSYIH dolar karsiligiyla siralanir; kuru olmayan sonra', () => {
  turkey(); // kasa 1 Mr ₺ + 4 Mn ₺ borc = 25,1 Mn $
  act('gov:update', { id: 'USA', patch: { currency: 'USD', econ: { budget: 30e6, gdp: 2e10 }, welfare: { stability: 'high' } } });
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 9e9, gdp: 1e15 }, welfare: { stability: 'low' } } });
  sync();
  W.flushWorld();
  const tur = cardOf('TUR');
  assert.match(txt(tur), /₺1 Mr/);
  assert.match(txt(tur.querySelector('.wld-usd')), /^≈ \$25,1 Mn$/);
  assert.match(N(tur.getAttribute('aria-label')), /Kasa: ₺1 Mr \(≈ \$25,1 Mn\)/);
  assert.equal(cardOf('USA').querySelector('.wld-usd'), null, 'dolarin karsiligi yazilmaz');
  assert.equal(cardOf('BWA').querySelector('.wld-usd'), null, 'eski adin kuru yok');
  click(field(section(), 'world.sort.budget'));
  assert.deepEqual(section().querySelectorAll('.wld-card').map((n) => n.dataset.owner), ['USA', 'TUR', 'BWA'], 'dolar karsiligi; kuru olmayan sonda');
  click(field(section(), 'world.sort.gdp'));
  assert.deepEqual(section().querySelectorAll('.wld-card').map((n) => n.dataset.owner), ['TUR', 'USA', 'BWA'], 'GSYIH: 100 Mr $ > 20 Mr $');
  assert.deepEqual(W.WORLD_SORTS, ['stability', 'budget', 'gdp', 'name']);
});

// ---------------------------------------------------------------- yan panel ve tesis paneli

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
};

test('yan panel: para cipi (simge, kod, kur), acilir pencere son degisim ve Kurlar baglantisi; kasa ozeti simgeli; imza kurla degisir', () => {
  turkey();
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  sync();
  const sig1 = GC.govSig('TUR');
  const sec = GC.govSection('TUR', h);
  const chip = field(sec, 'fx.chip.TRY');
  assert.ok(chip, 'para cipi');
  assert.match(txt(chip), /₺ TRY · 1 \$ = 50 ₺/);
  assert.match(txt(sec.querySelector('.fx-chip-pop')), /1 \$ = 50 ₺, son değişim -%20/);
  assert.match(txt(sec.querySelector('.zm-sec-sum')), /Kasa ₺1 Mr/);
  click(field(sec, 'fx.chip.TRY.board'));
  assert.deepEqual(leftTabs, ['updates']);
  assert.equal(field(section(), 'fx.tab').getAttribute('aria-selected'), 'true');
  act('fx:update', { rates: { TRY: 60 } });
  sync();
  assert.notEqual(GC.govSig('TUR'), sig1, 'kur degisince panel tazelenir');
  // eski serbest ad: cip yok
  act('gov:update', { id: 'BWA', patch: { currency: 'Pula', econ: { budget: 5 } } });
  sync();
  assert.equal(GC.govSection('BWA', h).querySelector('.fx-chip'), null);
  // delege de gorur (salt okunur), baglanti yine tahtaya
  viewer = A.profile.id;
  sync();
  assert.ok(field(GC.govSection('TUR', h), 'fx.chip.TRY'));
});

test('tesis paneli: aylik gelir, gider ve net birimli (simge), "≈ $" karsiligi', () => {
  turkey();
  const id = act('item:create', {
    item: { type: 'marker', layerId: L, title: 'Liman', icon: { key: 'zm:government' }, geometry: { type: 'Point', coordinates: [29, 41] },
      economy: { kind: 'mine', owner: 'TUR', income: 4000000, upkeep: 1000000 } },
  }).item.id;
  sync();
  const model = { kind: 'item', id, item: store.rawItem(id), fullAdmin: true };
  const sec = EI.economySection(model, h);
  const text = sec.textContent;
  assert.match(N(text), /Rakamlar: ayda \+₺3\.000\.000/);
  assert.match(N(text), /Aylık gelir \(₺\)/);
  assert.match(N(text), /Aylık net: \+₺3\.000\.000 \(≈ \$75\.000\)/);
  assert.notEqual(EI.economySig(model), '', 'imza');
});

// ---------------------------------------------------------------- bildirimler

test('kur bildirimi: %5 ten fazla oynayan para herkese; o parada borcu olan kartin delegasyonuna ve Kriz Masasina dis borc yuku', () => {
  turkey();
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  sync();
  act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  patchAll();
  NOTE.flushEcoNotify();
  assert.ok(toastTexts().some((x) => /^TRY %20 değer kaybetti; Türkiye dış borç yükü \+%25$/.test(x)), toastTexts().join(' | '));
  // %5 ve alti sessiz
  dom.toasts.replaceChildren();
  act('fx:update', { rates: { TRY: 51 } });
  patchAll();
  NOTE.flushEcoNotify();
  assert.equal(toastTexts().some((x) => /TRY/.test(x)), false);
  // delegasyon kendi kartinin yukunu gorur
  viewer = A.profile.id;
  sync();
  act('fx:update', { shock: { code: 'TRY', pct: 25 } });
  patchAll();
  NOTE.flushEcoNotify();
  assert.ok(toastTexts().some((x) => /^TRY %25 değer kazandı; Türkiye dış borç yükü -%20$/.test(x)), toastTexts().join(' | '));
  // oteki izleyici (gozlemci) yalniz kuru gorur
  const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: HASH });
  S.profiles.push(obs);
  viewer = obs.id;
  sync();
  dom.toasts.replaceChildren();
  act('fx:update', { shock: { code: 'TRY', pct: -10 } });
  patchAll();
  NOTE.flushEcoNotify();
  assert.deepEqual(toastTexts(), ['TRY %10 değer kaybetti']);
  // K-B: kuru belirlemek sok degil; bildirim baska sozle (kur yine herkese)
  dom.toasts.replaceChildren();
  act('fx:update', { rates: { TRY: 80 } });
  patchAll();
  NOTE.flushEcoNotify();
  assert.deepEqual(toastTexts(), ['TRY kuru yeniden belirlendi: 1 $ = 80 ₺']);
});

test('tarih ozeti (sunucu yolu): oyun tarihi ilerleyince Kriz Masasina ve delegasyona kisa ozet, gozlemciye yok; nedeni olmayan etki satiri tekrar etmez', () => {
  turkey();
  act('gov:update', { id: 'TUR', patch: { delegation: { profiles: [A.profile.id], groups: [] } } });
  for (const who of ['masa', 'dost', 'basin']) {
    if (who === 'basin') {
      const obs = makeProfile({ username: 'basin', displayName: 'Basın', role: 'observer', passHash: HASH });
      S.profiles.push(obs);
      viewer = obs.id;
    } else viewer = who === 'dost' ? A.profile.id : null;
    sync();
    dom.toasts.replaceChildren();
    const date = S.settings.gameDate;
    const next = `${Number(date.slice(0, 4)) + (who === 'masa' ? 0 : who === 'dost' ? 1 : 2)}-03-31`;
    applyOp(S, masa, { kind: 'session:update', patch: { settings: { gameDate: next } } }, { passHash: HASH });
    patchAll();
    NOTE.flushEcoNotify();
    const said = toastTexts();
    if (who === 'basin') assert.deepEqual(said, [], 'gozlemciye tarih ozeti gitmez');
    else {
      assert.equal(said.length, 1, `${who}: tek bildirim ${said.join(' | ')}`);
      assert.match(said[0], /^\d\d\/03\/\d{4}: Türkiye kasa ₺[^;]* arttı/, who);
    }
  }
});

test('tarih ozeti (saf): kasa, dis faiz, vadesi gelen borc, derece degisimi; Kriz Masasi butun kartlar, ozet kisa', () => {
  const card = (budget, ledger, stab) => ({ currency: 'TRY', updatedAt: 1, econ: { budget, gdp: 1000 }, welfare: { stability: stab }, ledger });
  const fx = { rates: { TRY: { perUsd: 50 } } };
  const r1 = { date: '2026-03-31', amount: -25000, days: 31, src: { inc: 1000, exp: 1000, fxi: 25000 } };
  const r2 = { date: '2026-03-15', amount: -5000000, loan: { k: 'ab12', kind: 'due', cur: 'USD', amt: 100000, perUsd: 50 } };
  const before = NOTE.econSnapshot({ session: { settings: { gameDate: '2026-02-28', fx } }, govs: { TUR: card(1e9, [], 'moderate'), MDG: card(10, [], 'high') } }, { desk: true });
  const after = NOTE.econSnapshot({ session: { settings: { gameDate: '2026-03-31', fx } }, govs: { TUR: card(1e9 - 5025000, [r2, r1], 'low'), MDG: card(10, [], 'high') } }, { desk: true });
  const ev = NOTE.econEventStep(before, after, { desk: true, nameOf: (c) => NAMES[c] || c });
  assert.equal(N(ev.dateText), '31/03/2026: Türkiye kasa ₺5 Mn azaldı (₺25.000 dış faiz ödendi), vadesi gelen borç ödendi: $100.000, İstikrar Orta → Düşük');
  assert.deepEqual(ev.lines.map((l) => l.owner), ['TUR']);
  assert.equal(ev.fxText, '');
  // tarih geri giderse ya da ayni kalirsa ozet yok
  assert.equal(NOTE.econEventStep(after, before, { desk: true }).dateText, '');
  // cok ulke: en cok iki satir ve "ve N ulke daha"
  const many = (date, b) => NOTE.econSnapshot({ session: { settings: { gameDate: date, fx } }, govs: Object.fromEntries(['TUR', 'MDG', 'BWA', 'ZAF'].map((o) => [o, card(b, [], 'high')])) }, { desk: true });
  const ev2 = NOTE.econEventStep(many('2026-02-28', 100), many('2026-03-31', 90), { desk: true, nameOf: (c) => NAMES[c] || c });
  assert.match(N(ev2.dateText), /^31\/03\/2026: .+; .+ ve 2 ülke daha$/);
});

// ---------------------------------------------------------------- kaynak

test('kaynak: baglam notu, em dash yok, LF, her t( iki argumanli, yasak sozcuk yok, tek tirnakli EN dizgide kesme yok; world.css tema belirtecleri', () => {
  for (const f of ['public/js/fx-panel.js', 'public/js/world-panel.js', 'public/js/eco-notify.js', 'public/js/panels/gov-card.js', 'public/js/panels/economy-item.js', 'public/css/world.css']) {
    const src = read(f);
    assert.match(src.split('\n')[0], /Nomos: kurgusal Model BM kriz haritasi\./, `${f}: baglam notu`);
    assert.equal(src.includes('—'), false, `${f}: em dash`);
    assert.equal(src.includes('\r'), false, `${f}: LF`);
    if (!f.endsWith('.js')) continue;
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*([,)])/g)) assert.equal(m[2], ',', `${f}: tek dilli t('${m[1]}')`);
    for (const m of src.matchAll(/\bt\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g)) {
      assert.doesNotMatch(`${m[1]} ${m[2]}`, /fact[iıİI]on/iu, `${f}: yasak kok`);
      assert.doesNotMatch(m[2], /\b[Rr]ounds?\b/, `${f}: round`);
      assert.doesNotMatch(m[1], /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|da|dan|a)?(?![\p{L}])/u, `${f}: tur`);
      assert.equal(m[2].includes("\\'"), false, `${f}: EN kesme isareti`);
    }
  }
  const css = read('public/css/world.css').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.deepEqual(css.match(/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/gi) || [], [], 'yalniz tema belirtecleri');
  const phone = css.slice(css.indexOf('@media (max-width: 720px)'));
  assert.match(phone, /\.fx-row-head, \.fx-btn, \.fx-chip-sum, \.wld-tab \{ min-height: 44px; \}/, 'telefonda dokunma alani');
  assert.match(phone, /\.fx-acts \{[^}]*flex-wrap: wrap;/, 'sok dugmeleri sarar');
  assert.doesNotMatch(read('public/js/world-panel.js'), /ledger|baseIncome|baseExpense|economyView|\.eff\b|delegation/, 'gizli alan okunmaz');
});
