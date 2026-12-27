// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v39 Asama 3, sunucu: kayit noktasi ve otomatik yedek kur
// tablosunu tasir (eski kayitta yoksa bugunku kur kalir); v38'den gelen kodlu ama kursuz kartta gov:loan ve gov:model on kuru ayni
// islemde tohumlar (yukleme yazmaz); kurgusal para olusturma ve secme tek gov:update; kismi odemede kalan tutar paranin ondaligina
// yuvarlanir. Butun kurlar ve tutarlar komitenin kurgusudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { applyOp, newSessionData, makeProfile, upgradeSession, roundContent, sanitizeContent } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { createBackups } from '../../server/backup.js';
import { trimToRawKeys } from '../../server/round-read.js';
import { sessionFromProject, PROJECT_FORMAT } from '../../server/routes.js';
import { templateSource } from '../../server/template.js';
import { seedRate } from '../../shared/currencies.js';
import { loanRest, minorOf } from '../../shared/fx.js';

const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const ser = (s) => JSON.stringify(s);
const TAB = 'sekmeAnahtari_v39a3s1';

function scene({ date = '2026-03-01' } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Aşama 3', admin });
  const d1 = makeProfile({ username: 'turkiye', displayName: 'Türkiye Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d1);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  if (date) act('session:update', { patch: { settings: { gameDate: date } } });
  return { s, admin, d1, act, undo };
}
function rejects(s, fn, re) {
  const before = ser(s);
  let err = null;
  try { fn(); } catch (e) { err = e; }
  assert.ok(err, 'islem reddedilmeliydi');
  assert.ok(err.message && err.messageEn && err.message !== err.messageEn, 'iki dilli hata');
  if (re) assert.match(`${err.message} | ${err.messageEn}`, re);
  assert.equal(ser(s), before, 'reddedilen islem oturumu degistirmez');
}
const core = (s) => ser({ govs: s.govs || null, settings: s.settings });

// ---------------------------------------------------------------- 1. kayit noktasi, yedek, geri yukleme

test('1. kayit noktasi kur tablosunu tasir; geri yukleme kartlarla birlikte kuru da dondurur; "Geri yükleme öncesi" tek adimda geri getirir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e7, gdp: 1e12 } } });
  c.act('fx:update', { rates: { TRY: 40 } });
  c.act('fx:update', { custom: { add: { code: 'QZB', name: 'Zorbi', symbol: 'Z', perUsd: 12 } } });
  c.act('fx:update', { shock: { code: 'TRY', pct: -20 } });
  const saved = ser(c.s.settings.fx);
  c.act('snapshot:create', { name: 'Önce' });
  const id = c.s.snapshots.at(-1).id;
  assert.equal(ser(roundContent(c.s).fx), saved, 'icerikte kur tablosu');
  c.act('fx:update', { rates: { TRY: 70, EUR: 0.9 } });
  c.act('fx:update', { custom: { remove: 'QZB' } });
  const before = core(c.s);
  const res = c.act('snapshot:restore', { id });
  assert.equal(ser(c.s.settings.fx), saved, 'kur kayit noktasindaki hale doner');
  assert.equal(res.changed.session, true, 'ayarlar yayinlanir');
  // geri yukleme Ctrl+Z sirasini temizler (SPEC-v12 karar 5); tek adimlik geri donusu otomatik "Geri yükleme öncesi" kaydidir
  const auto = c.s.snapshots.at(-1);
  assert.equal(auto.auto, true);
  c.act('snapshot:restore', { id: auto.id });
  assert.equal(core(c.s), before, 'kartlar ve kur birlikte geri gelir');
});

test('1. eski kayit noktasinda (fx yok) bugunku kur kalir; kursuz komitenin yeni kaydi bos tablo tasir (SPEC-v40 BR-05)', () => {
  const c = scene();
  assert.deepEqual(roundContent(c.s).fx, {}, 'kur yoksa bos tablo yazilir');
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1 } } });
  c.act('snapshot:create', { name: 'Eski biçim' });
  const snap = c.s.snapshots.at(-1);
  delete snap.data.fx; // v39 asama 2 ve oncesi kayit noktasi
  c.act('fx:update', { rates: { TRY: 70 } });
  const now = ser(c.s.settings.fx);
  c.act('snapshot:restore', { id: snap.id });
  assert.equal(ser(c.s.settings.fx), now);
  // bozuk fx alani bugunku kuru silmez
  snap.data.fx = { rates: { TRY: { perUsd: 'x' } } };
  c.act('snapshot:restore', { id: snap.id });
  assert.equal(ser(c.s.settings.fx), now);
  assert.equal('fx' in sanitizeContent({ layers: [], items: [] }), false);
});

test('1. otomatik yedek dosyasi: kur tablosu data kisminda; geri yukleme dondurur; kursuz komitede bos tablo (SPEC-v40 BR-05)', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nomos-v39a3-'));
  try {
    const b = createBackups({ dataDir: dir, db: null, intervalMs: 0 });
    const bare = scene();
    const m0 = await b.backupSession(bare.s, { force: true });
    assert.deepEqual((await b.read(bare.s.id, m0.id)).data.fx, {});
    const c = scene();
    c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1 } } });
    c.act('fx:update', { rates: { TRY: 40 } });
    const saved = ser(c.s.settings.fx);
    const meta = await b.backupSession(c.s, { force: true });
    const read = await b.read(c.s.id, meta.id);
    assert.equal(ser(read.data.fx), saved);
    c.act('fx:update', { rates: { TRY: 90 } });
    const before = core(c.s);
    c.act('backup:restore', { id: meta.id }, { ctx: { backup: read } });
    assert.equal(ser(c.s.settings.fx), saved);
    c.act('snapshot:restore', { id: c.s.snapshots.at(-1).id });
    assert.equal(core(c.s), before, 'geri yukleme oncesi kaydi kuru da tasir');
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('1. kayit noktasi okuma ucu, proje dosyasi ve kayittan sablon kur tablosunu o kayittan alir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { gdp: 1 } } });
  c.act('fx:update', { rates: { TRY: 40 } });
  const raw = JSON.parse(ser(roundContent(c.s)));
  const data = trimToRawKeys(sanitizeContent(structuredClone(raw), { checkLayers: false }), Object.keys(raw));
  assert.equal(data.fx.rates.TRY.perUsd, 40, 'oynatici ve sunum bu alani alir');
  c.act('fx:update', { rates: { TRY: 90 } });
  assert.equal(templateSource(c.s, { round: { data, rawKeys: Object.keys(raw) } }).settings.fx.rates.TRY.perUsd, 40, 'sablon kayittaki kurla');
  const { fx: _f, ...old } = data;
  assert.equal(templateSource(c.s, { round: { data: old, rawKeys: Object.keys(old) } }).settings.fx.rates.TRY.perUsd, 90, 'eski kayitta bugunku kur');
  assert.equal(c.s.settings.fx.rates.TRY.perUsd, 90, 'oturum degismez');
  const profiles = [{ id: 'p_masa000001', username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH }];
  const out = sessionFromProject(JSON.parse(ser({ format: PROJECT_FORMAT, version: 1, name: 'Proje', profiles, layers: [], items: [], countries: {},
    settings: c.s.settings, govs: c.s.govs, snapshots: [{ id: 'n_abcdef12', name: 'Kayıt', data: raw }] })));
  assert.equal(out.snapshots[0].data.fx.rates.TRY.perUsd, 40);
});

// ---------------------------------------------------------------- 2. kodu yazili, kuru olmayan v38 karti

function oldCard(c, extra = {}) {
  c.s.govs = { TUR: { id: 'TUR', updatedAt: 5, currency: 'TRY', econ: { gdp: 1e12, inflation: 20, interestRate: 10, budget: 1e7 }, baseIncome: 5e6, baseExpense: 4e6, settledThrough: '2026-03-01', ...extra } };
}

test('2. yukleme kur yazmaz (bayt uyumu); gov:loan take kartin ve kalemin kurunu ayni islemde tohumlar; tek geri al', () => {
  const c = scene();
  oldCard(c);
  const text = ser(c.s);
  assert.equal(ser(upgradeSession(JSON.parse(text), () => {})), text, 'yukleme yazmaz');
  const before = core(c.s);
  const r = c.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'EUR', amount: 1000, rate: 5 } });
  assert.deepEqual(Object.keys(c.s.settings.fx.rates), ['EUR', 'TRY']);
  assert.equal(c.s.settings.fx.rates.TRY.perUsd, seedRate('TRY'));
  assert.deepEqual(r.data.fx, c.s.settings.fx);
  assert.equal(r.changed.session, true);
  c.undo();
  assert.equal(core(c.s), before, 'kalem, kasa ve iki kur birlikte geri');
});

test('2. gov:loan record ve repay ile gov:model on da eksik kurlari tohumlar; remove tohumlamaz; baslangic kuru olmayan kod reddedilir', () => {
  const a = scene();
  oldCard(a);
  a.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 5 } });
  assert.deepEqual(Object.keys(a.s.settings.fx.rates), ['TRY']);
  const loans = [{ k: 'ab12', cur: 'EUR', amount: 1000, rate: 5 }];
  const b = scene();
  oldCard(b, { loans });
  b.act('gov:loan', { id: 'TUR', action: 'repay', k: 'ab12', amount: 100 });
  assert.deepEqual(Object.keys(b.s.settings.fx.rates), ['EUR', 'TRY']);
  const m = scene();
  oldCard(m, { loans });
  const before = core(m.s);
  const r = m.act('gov:model', { id: 'TUR', action: 'on' });
  assert.deepEqual(Object.keys(m.s.settings.fx.rates), ['EUR', 'TRY'], 'kart ve kalem parasi');
  assert.deepEqual(r.data.fx, m.s.settings.fx);
  assert.equal(m.s.govs.TUR.model.v, 1);
  m.undo();
  assert.equal(core(m.s), before);
  // kurulumun kisa yolu (gov:update model on) da ayni kuralla
  m.act('gov:update', { id: 'TUR', patch: { model: { on: true } } });
  assert.deepEqual(Object.keys(m.s.settings.fx.rates), ['EUR', 'TRY']);
  // kapatma ve sabitleme kur yazmaz
  const p = scene();
  oldCard(p, { loans });
  p.act('gov:loan', { id: 'TUR', action: 'remove', k: 'ab12' });
  assert.equal('fx' in p.s.settings, false);
  // Kriz Masasinin kuru ezilmez
  const q = scene();
  oldCard(q);
  q.act('fx:update', { rates: { TRY: 40 } });
  q.act('gov:model', { id: 'TUR', action: 'on' });
  assert.equal(q.s.settings.fx.rates.TRY.perUsd, 40);
  // baslangic kuru olmayan kart parasi: take yine anlasilir hatayla reddedilir
  const x = scene();
  oldCard(x, { currency: 'XDR' });
  rejects(x.s, () => x.act('gov:loan', { id: 'TUR', action: 'take', loan: { cur: 'USD', amount: 5 } }), /XDR/);
});

// ---------------------------------------------------------------- 3. kurgusal para olustur + sec tek islem

const ZORBI = { code: 'QZO', name: 'Zorbi', nameEn: 'Zorbi', symbol: 'Z', perUsd: 100 };

test('3. gov:update customCurrency: para, kuru ve secim tek islem ve tek geri al; karta yeni alan yazilmaz', () => {
  const c = scene();
  const before = core(c.s);
  const r = c.act('gov:update', { id: 'BWA', patch: { currency: 'QZO', econ: { gdp: 1e9 }, model: { on: true } }, customCurrency: ZORBI });
  assert.equal(c.s.govs.BWA.currency, 'QZO');
  assert.equal('customCurrency' in c.s.govs.BWA, false);
  // auto (SPEC-v40 5): satiri masa degil kart acti
  assert.deepEqual(c.s.settings.fx, { rates: { QZO: { perUsd: 100 } }, custom: [{ code: 'QZO', name: 'Zorbi', nameEn: 'Zorbi', symbol: 'Z' }], auto: ['QZO'] });
  assert.equal(r.changed.session, true);
  assert.equal(c.s.govs.BWA.model.v, 1);
  c.undo();
  assert.equal(core(c.s), before, 'para da kart da gider');
  // fx:update custom.add ile ayni tablo; tek fark kaynak isareti (SPEC-v40 5 auto)
  const d = scene();
  d.act('fx:update', { custom: { add: ZORBI } });
  c.act('gov:update', { id: 'BWA', patch: { currency: 'QZO' }, customCurrency: ZORBI });
  const { auto, ...table } = c.s.settings.fx;
  assert.deepEqual(auto, ['QZO']);
  assert.equal(ser(table), ser(d.s.settings.fx), 'ayni kod, ayni sonuc');
});

test('3. customCurrency dogrulamasi fx:update ile ayni hatalar; secilmeyen para, delege ve eski serbest ad', () => {
  const c = scene();
  const bad = [[{ ...ZORBI, code: 'EUR' }, 'EUR'], [{ ...ZORBI, name: '  ' }, 'QZO'], [{ ...ZORBI, code: 'qzo' }, 'qzo'], [{ ...ZORBI, perUsd: -1 }, 'QZO'], ['x', 'QZO']];
  for (const [def, cur] of bad) {
    const msg = (fn) => { try { fn(); return ''; } catch (e) { return e.message; } };
    const a = msg(() => c.act('fx:update', { custom: { add: def } }));
    rejects(c.s, () => c.act('gov:update', { id: 'BWA', patch: { currency: cur, econ: { gdp: 1 } }, customCurrency: def }));
    if (typeof def !== 'string') assert.equal(msg(() => c.act('gov:update', { id: 'BWA', patch: { currency: cur }, customCurrency: def })), a, 'ayni hata metni');
  }
  rejects(c.s, () => c.act('gov:update', { id: 'BWA', patch: { econ: { gdp: 1 } }, customCurrency: ZORBI }), /seçilmeli|chosen/);
  rejects(c.s, () => c.act('gov:update', { id: 'BWA', patch: { currency: 'TRY' }, customCurrency: ZORBI }), /seçilmeli|chosen/);
  rejects(c.s, () => c.act('gov:update', { id: 'BWA', patch: { currency: 'QZO' }, customCurrency: ZORBI }, { by: c.d1 }));
  // kartta ayni yazi eski serbest ad olarak duruyorsa kart degismez ama para dogar
  c.act('gov:update', { id: 'BWA', patch: { currency: 'QZO' } });
  assert.equal('fx' in c.s.settings, false);
  c.act('gov:update', { id: 'BWA', patch: { currency: 'QZO' }, customCurrency: ZORBI });
  assert.equal(c.s.settings.fx.rates.QZO.perUsd, 100);
  rejects(c.s, () => c.act('gov:update', { id: 'ZAF', patch: { currency: 'QZO' }, customCurrency: ZORBI }), /zaten var|already exists/);
});

// ---------------------------------------------------------------- 4. kismi odeme

test('4. loanRest: kalan paranin ondaligina yuvarlanir; en kucuk birimin yarisinin altinda kalem kapanir', () => {
  assert.equal(minorOf('JPY'), 0);
  assert.equal(minorOf('KWD'), 3);
  assert.equal(minorOf('USD'), 2);
  assert.equal(minorOf('QZO'), 2, 'kurgusal para iki ondalik');
  assert.equal(loanRest(0.3, 0.1, 'USD'), 0.2, 'kayan nokta artigi yok');
  assert.equal(loanRest(100000, 33333.33, 'USD'), 66666.67);
  assert.equal(loanRest(100, 99.996, 'USD'), 0, 'yarim sentin altinda kapanir');
  assert.equal(loanRest(100, 99.994, 'USD'), 0.01);
  assert.equal(loanRest(1000, 999.6, 'JPY'), 0);
  assert.equal(loanRest(1000, 999.4, 'JPY'), 1);
  assert.equal(loanRest(10, 9.9996, 'KWD'), 0);
  assert.equal(loanRest(1e15, 1e15 - 1000, 'USD'), 1000, 'buyuk borcta kucuk kalan silinmez');
  assert.equal(loanRest(5e17, 2e17, 'IDR'), 3e17);
  assert.equal(loanRest(5, 5, 'USD'), 0);
});

test('4. gov:loan repay: ardisik kismi odemeler temiz kalan birakir; yarim sentin altindaki kalan kalemi kapatir', () => {
  const c = scene();
  c.act('gov:update', { id: 'TUR', patch: { currency: 'TRY', econ: { budget: 1e9 } } });
  const k = c.act('gov:loan', { id: 'TUR', action: 'record', loan: { cur: 'USD', amount: 0.3 } }).data.k;
  c.act('gov:loan', { id: 'TUR', action: 'repay', k, amount: 0.1 });
  assert.equal(c.s.govs.TUR.loans[0].amount, 0.2);
  c.act('gov:loan', { id: 'TUR', action: 'repay', k, amount: 0.1 });
  assert.equal(c.s.govs.TUR.loans[0].amount, 0.1);
  c.act('gov:loan', { id: 'TUR', action: 'repay', k, amount: 0.097 });
  assert.equal('loans' in c.s.govs.TUR, false, 'kalan 0,003: kalem kapanir');
});
