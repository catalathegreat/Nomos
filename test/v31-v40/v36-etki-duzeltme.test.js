// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v36 asama 1A bagimsiz inceleme duzeltmeleri:
// sinir disi tabanda kirpma etkinin yonunu cevirmez; buyuk tutarlarda deger uydurulmaz (toplam 0 ise taban aynen kalir); oyun
// tarihiyle baslayan kart bosaltilinca silinir; yalniz etki degisince ortak updatedAt korunur (kartini goremeyen rakibe yama yok);
// tesis satirinin durum etiketi turetilmis durumu (imha, planlanan) gosterir; katman gorunurlugu degisince delegasyonun dokumu tam
// durumla tazelenir. Rakamlar komitenin kurgusal senaryosudur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { applyEffects } from '../../shared/effects.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { buildFullState, captureState, computeViewerPatches } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { filterStateFor } from '../../shared/visibility.js';
import { STATUSES } from '../../shared/schema.js';
import { label } from '../../shared/i18n.js';

// public/js modulleri '/shared/...' yolunu kullanir (tarayici): testte depo kokune cozulur
const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
globalThis.localStorage = globalThis.localStorage || (() => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } }; })();

const FAKE_HASH ='scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const pt = (lng = 25, lat = -22) => ({ type: 'Point', coordinates: [lng, lat] });
const W = (key, amount) => ({ section: 'welfare', key, amount });
const TAB = 'sekmeAnahtari_v36duz01';
const one = (section, key, amount, factor = 1) => [{ id: 'a', section, key, amount, factor }];

function scene() {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Etki Duzeltme', admin });
  const d1 = makeProfile({ username: 'botsvana', displayName: 'Botsvana Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  const d2 = makeProfile({ username: 'namibya', displayName: 'Namibya Heyeti', role: 'delegate', passHash: FAKE_HASH, canEdit: true });
  s.profiles.push(d1, d2);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { by = admin, ctx = {} } = {}) => {
    const before = by.role === 'admin' ? captureHistory(s, captureState(s)) : null;
    const res = applyOp(s, by, { kind, ...payload }, ctx);
    if (before) history.record(s, { profile: by, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  const pub = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const setDate = (gameDate) => act('session:update', { patch: { settings: { gameDate } } });
  const facility = (economy, extra = {}) => act('item:create', { item: { type: 'marker', layerId: pub.id, geometry: pt(), title: 'Tesis', economy, ...extra } }).data.item;
  const full = (by) => filterStateFor(buildFullState(s), by);
  const patches = (kind, payload, who = [d1, d2]) => {
    const before = captureState(s);
    const res = act(kind, payload);
    return computeViewerPatches(s, before, res, who.map((p) => [p, { rev: 0, palette: null, layers: null, commands: null, listOrder: null }]));
  };
  return { s, admin, d1, d2, act, undo, pub, setDate, facility, full, patches };
}

// ---------------------------------------------------------------- bulgu 1: sinir disi taban

test('applyEffects: sinir disindaki taban kirpmayla sinira cekilmez; etki yonunu cevirmez, disari dogru etki yok sayilir', () => {
  const v = (base, key, amount) => applyEffects({ econ: { [key]: base } }, one('econ', key, amount)).card.econ[key];
  assert.equal(v(2500, 'inflation', 5), 2500, 'hiperenflasyon tabani + etki 1000 olmaz');
  assert.equal(v(2500, 'inflation', -5), 2495, 'iceri dogru etki islenir');
  assert.equal(v(-150, 'gdpGrowth', 2), -148);
  assert.equal(v(-150, 'gdpGrowth', -2), -150, 'disari dogru etki tabani gecmez');
  assert.equal(v(999, 'inflation', 5), 1000, 'sinir icindeki taban yine kirpilir');
  assert.equal(v(5, 'gdp', -10), 0);
  assert.equal(v(-20, 'gdp', 5), -15, 'eksi taban (dosyadan) etkiyle yukari');
  const same = { econ: { inflation: 2500 } };
  assert.equal(applyEffects(same, one('econ', 'inflation', 5)).card, same, 'deger degismezse kart kopyalanmaz');
});

// ---------------------------------------------------------------- bulgu 2: buyuk tutar ve sifir toplam

test('applyEffects: buyuk tutarda deger uydurulmaz; toplam 0 ise taban aynen kalir (kart kopyalanmaz)', () => {
  const big = { econ: { gdp: 182430775313181 } };
  const r0 = applyEffects(big, one('econ', 'gdp', 1000, 0));
  assert.equal(r0.card, big, 'carpani 0 olan etki tabani degistirmez');
  assert.equal(r0.explain['econ.gdp'].value, 182430775313181);
  assert.equal(applyEffects({ econ: { gdp: 676998509567548 } }, one('econ', 'gdp', 1000)).card.econ.gdp, 676998509568548);
  assert.equal(applyEffects({ econ: { gdp: 676998509567548 } }, one('econ', 'gdp', 0.5)).card.econ.gdp, 676998509567548.5);
  const frac = { econ: { unemployed: 10.5 } };
  assert.equal(applyEffects(frac, one('econ', 'unemployed', 7, 0)).card, frac, 'kisi tabani toplam 0 iken yuvarlanmaz');
  // kucuk ondalik gurultusu yine temizlenir
  assert.equal(applyEffects({ econ: { inflation: 12.1 } }, one('econ', 'inflation', 0.2)).card.econ.inflation, 12.3);
  const parts = [{ id: 'a', section: 'econ', key: 'gdp', amount: 1e14 + 0.1, factor: 0.5 }, { id: 'b', section: 'econ', key: 'gdp', amount: 1e14, factor: 0.5 }];
  assert.equal(applyEffects({ econ: { gdp: 1 } }, parts).explain['econ.gdp'].sum, 1e14 + 0.05);
});

// ---------------------------------------------------------------- bulgu 5: bos kalan kart

test('gov:update: oyun tarihiyle dogan ya da tarihle baslayan kart bosaltilinca silinir; Ctrl+Z geri getirir', () => {
  const { s, act, undo, setDate } = scene();
  setDate('2026-01-10');
  act('gov:update', { id: 'BWA', patch: { welfare: { stability: 'moderate' } } });
  assert.equal(s.govs.BWA.settledThrough, '2026-01-10');
  const r = act('gov:update', { id: 'BWA', patch: { welfare: null } });
  assert.equal('govs' in s, false, 'yalniz islenmis gun tasiyan kart kalmaz');
  assert.equal(r.data.gov, null);
  undo();
  assert.equal(s.govs.BWA.welfare.stability, 'moderate');
  assert.equal(s.govs.BWA.settledThrough, '2026-01-10');
  // tarihsiz dogup tarihle baslayan kart
  act('gov:update', { id: 'NAM', patch: { currency: 'NAD' } });
  setDate('2026-02-01');
  assert.equal(s.govs.NAM.settledThrough, '2026-02-01');
  act('gov:update', { id: 'NAM', patch: { currency: null } });
  assert.equal('NAM' in s.govs, false);
  // kasa hareketi olan kart icerik tasir, silinmez (v35 kurali)
  act('gov:update', { id: 'ZAF', patch: { baseIncome: 3000 } });
  setDate('2026-03-01');
  assert.ok(s.govs.ZAF.ledger && s.govs.ZAF.ledger.length, 'tarihle islendi');
  act('gov:update', { id: 'ZAF', patch: { baseIncome: null, econ: null } });
  assert.ok(s.govs.ZAF && s.govs.ZAF.ledger.length, 'hareket gecmisi kalir');
});

// ---------------------------------------------------------------- bulgu 6: yalniz etki degisince damga

test('item:update: yalniz etki degisince ortak updatedAt korunur; rakip yalniz etkin degeri alir (SPEC-v37 1.1), delegasyon dokumu de alir', () => {
  const { s, act, d1, facility, patches } = scene();
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] }, welfare: { stability: 'moderate' } } });
  const f = facility({ kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] });
  const stamp = s.items.find((x) => x.id === f.id).updatedAt;
  const [p1, p2] = patches('item:update', { id: f.id, patch: { economy: { kind: 'institution', owner: 'BWA', effects: [W('stability', 2)] } } });
  assert.equal(s.items.find((x) => x.id === f.id).updatedAt, stamp, 'damga ayni');
  // SPEC-v37 1.1: kart herkese acik; rakip yeni etkin degeri alir ama etki dokumunu ve tesis rakamlarini almaz
  assert.ok(p2 && p2.govs, 'rakip kartin yeni halini alir');
  assert.equal(p2.govs.upsert[0].welfare.stability, 'veryHigh');
  assert.ok(!JSON.stringify(p2).includes('economyView'), 'rakibe tesis rakami gitmez');
  assert.ok(!JSON.stringify(p2).includes('"eff"'), 'rakibe etki dokumu gitmez');
  assert.deepEqual(p1.items.upsert[0].economyView.effects, [W('stability', 2)], 'delegasyon yeni etkiyi alir');
  assert.equal(p1.govs.upsert[0].welfare.stability, 'veryHigh');
  // durum degisikligi (turetilmis durum) yine ortak alandir
  act('item:update', { id: f.id, patch: { status: 'damaged' } });
  assert.notEqual(s.items.find((x) => x.id === f.id).updatedAt, stamp);
});

// ---------------------------------------------------------------- bulgu 3: durum etiketi

test('gov-model: tesis satirinin durumu turetilmis kosuldur; etiket imha ve planlanani adlandirir', async () => {
  const M = await import('../../public/js/gov-model.js');
  const lab = (k) => label(STATUSES.find((x) => x.key === k));
  assert.equal(M.STATE_LABEL('destroyed'), lab('destroyed'));
  assert.equal(M.STATE_LABEL('planned'), lab('planned'));
  assert.notEqual(M.STATE_LABEL('destroyed'), M.STATE_LABEL(''));
  assert.notEqual(M.STATE_LABEL('closed'), M.STATE_LABEL(''));
  const raw = { items: [
    { id: 'a', type: 'marker', status: 'destroyed', economy: { kind: 'mine', owner: 'BWA', income: 100 } },
    { id: 'b', type: 'marker', status: 'active', economy: { kind: 'mine', owner: 'BWA', income: 100, state: 'closed' } },
    { id: 'c', type: 'marker', status: 'active', economy: { kind: 'mine', owner: 'BWA', income: 100 } },
  ] };
  assert.deepEqual(M.facilityRows(raw, 'BWA', { desk: true }).map((r) => [r.id, r.state, r.net]), [['a', 'destroyed', 0], ['b', 'closed', 0], ['c', undefined, 100]]);
  // delege kopyasi: economyView.state zaten turetilmis
  const view = { items: [{ id: 'a', type: 'marker', status: 'planned', economyView: { kind: 'mine', owner: 'BWA', state: 'planned', income: 100 } }] };
  assert.deepEqual(M.facilityRows(view, 'BWA').map((r) => [r.state, r.net]), [['planned', 0]]);
  // kayit noktasi onizlemesi: delege yolunda ham economy (viewEconomy), durum yine ikonun status'undan
  assert.deepEqual(M.facilityRows(raw, 'BWA').map((r) => [r.id, r.state]), [['a', 'destroyed'], ['b', 'closed'], ['c', undefined]]);
});

// ---------------------------------------------------------------- bulgu 4 ve 7: katman gorunurlugu

test('layer:update gorunurluk: tam durum gider (broad) ve delegasyonun dokumu gizlenen ikonu other payina tasir', () => {
  const { act, d1, facility, full, pub } = scene();
  act('gov:update', { id: 'BWA', patch: { delegation: { profiles: [d1.id] }, welfare: { stability: 'moderate' } } });
  const f = facility({ kind: 'institution', owner: 'BWA', effects: [W('stability', 1)] });
  assert.deepEqual(full(d1).govs.BWA.eff['welfare.stability'].parts.map((p) => p.id), [f.id]);
  const r = act('layer:update', { id: pub.id, patch: { visibility: { mode: 'admin' } } });
  assert.equal(r.broad, true, 'yayin yolu butun izleyicilere tam durumu yeniden gonderir');
  const row = full(d1).govs.BWA.eff['welfare.stability'];
  assert.deepEqual(row.parts, []);
  assert.equal(row.other, 1);
  const back = act('layer:update', { id: pub.id, patch: { visibility: { mode: 'public' } } });
  assert.equal(back.broad, true);
  assert.deepEqual(full(d1).govs.BWA.eff['welfare.stability'].parts.map((p) => p.id), [f.id]);
});
