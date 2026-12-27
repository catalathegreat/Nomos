// Nomos: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v35 son butunlesik inceleme bulgulari
// (docs/denetim/v35-2026-12-14/son-inceleme.md):
//   S-1 kayit noktasi onizlemesi: kartlar kayit noktasindan gelir (canli kart degil); sunumdaki onizlemede yalniz canlida da
//       duran kart (SPEC-v37 1.1: gorunurluk alani okunmaz); Kriz Masasinin salt okunur onizlemesinde tesis rakamlari ham economy alanindan okunur.
//   S-2 tesis tablosunda ad etkin dilde. S-3 delegenin aylik neti "gorunen" diye etiketlenir. S-4 Ingilizce tekil bildirim.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});
function memStore() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: (k) => { m.delete(k); } };
}
globalThis.localStorage = globalThis.localStorage || memStore();
globalThis.localStorage.setItem('nomos.lang', 'tr');

const core = await import('../../public/js/roundplay-core.js');
const M = await import('../../public/js/gov-model.js');
const { setLang } = await import('../../shared/i18n.js');
const { PUBLIC_VIEWER } = await import('../../shared/public-viewer.js');
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const pub = { mode: 'public' };
const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const mine = (id, owner, income, extra = {}) => ({
  id, layerId: 'l1', type: 'marker', title: 'Orapa madeni', titleEn: 'Orapa mine', geometry: point(1, 1), visibility: { mode: 'inherit' },
  economy: { kind: 'mine', owner, income, upkeep: 0, ...extra },
});

function liveState() {
  return {
    session: { id: 's1', name: 'Komite', settings: { gameDate: '1975-03-01' } },
    me: { id: 'p_a', role: 'admin' }, profiles: [{ id: 'p_a', role: 'admin' }], groups: [], bulletins: [], log: [], online: [],
    layers: [{ id: 'l1', name: 'K', order: 0, visibility: pub }],
    items: [], palette: [], factions: [], unitTypes: [], battles: [], countries: {}, relations: {}, balance: {},
    govs: {
      BWA: { econ: { budget: 999 }, baseIncome: 100, visibility: pub },
      TUR: { econ: { budget: 5 }, visibility: { mode: 'admin' } },
    },
  };
}

test('S-1: onizleme kartlari kayit noktasindan alir, raw degismez', () => {
  const live = liveState();
  const round = { govs: { BWA: { econ: { budget: 12 }, baseIncome: 100, visibility: pub } }, items: [] };
  const out = core.composeRoundState(live, round);
  assert.equal(out.govs.BWA.econ.budget, 12, 'kayit noktasindaki kasa');
  assert.equal(out.govs.TUR, undefined, 'kayit noktasinda olmayan kart canlidan sizmaz');
  assert.equal(live.govs.BWA.econ.budget, 999, 'canli durum degismedi');
  // eski bicim kayit noktasi (govs yok): canli kartlar kalir
  assert.equal(core.composeRoundState(live, { items: [] }).govs.BWA.econ.budget, 999);
});

// SPEC-v37 1.1: kartin gorunurluk alani artik okunmaz (Kriz Masasi disindaki herkes, sunum dahil, karti gorur). K-4 senaryosu
// gorunurluk yerine kart silme ve gizli bolum uzerinden: canlida silinen kart sunumda acilmaz, gizli bolum sunuma gitmez.
test('S-1: sunumdaki onizlemede yalniz canlida da duran kart; gizli bolum gitmez (K-4 yalniz daraltir, SPEC-v37 1.1)', () => {
  const live = liveState();
  live.govs.TUR = { ...live.govs.TUR, secret: ['econ'], currency: 'Lira' };
  const round = {
    layers: live.layers, items: [],
    govs: {
      BWA: { econ: { budget: 12 }, visibility: pub },
      TUR: { econ: { budget: 7 }, currency: 'Lira', secret: ['econ'], visibility: { mode: 'admin' } }, // eski kayit: alan okunmaz
      NAM: { econ: { budget: 3 }, visibility: pub }, // kayit noktasinda vardi, canlida silindi
    },
  };
  const out = core.publicRoundView(live, round, PUBLIC_VIEWER);
  assert.ok(out.govs.BWA, 'iki yerde de duran kart gorunur');
  assert.deepEqual(out.govs.TUR, { currency: 'Lira' }, 'eski "yalniz Kriz Masasi" kart da gider; gizli bolum gitmez');
  assert.equal(out.govs.NAM, undefined, 'canlida silinen kart sunumda acilmaz');
});

test('S-1: salt okunur yol ham economy alanini okur (Kriz Masasinin onizlemesi); delege economyView', () => {
  assert.equal(M.viewEconomy(null), null);
  assert.equal(M.viewEconomy({ type: 'polygon', economy: { kind: 'mine' } }), null);
  const ham = mine('i1', 'BWA', 1000);
  assert.equal(M.viewEconomy(ham).income, 1000);
  const delege = { id: 'i2', type: 'marker', economyView: { kind: 'mine', owner: 'BWA', state: 'damaged' } };
  assert.equal(M.viewEconomy(delege).state, 'damaged');
  const state = { items: [ham, mine('i3', 'TUR', 50)] };
  assert.equal(M.viewMonthly(state, 'BWA', { baseIncome: 100 }), 1100, 'taban + tesis (onceki: yalniz 100)');
  const rows = M.facilityRows(state, 'BWA', { desk: false });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].numbers, true);
  assert.equal(rows[0].net, 1000);
});

test('S-2: tesis tablosunda ad etkin dilde; S-3: delegenin neti "gorunen"', () => {
  const state = { items: [mine('i1', 'BWA', 1000)] };
  try {
    setLang('en', { reload: false });
    assert.equal(M.facilityRows(state, 'BWA', { desk: true })[0].title, 'Orapa mine');
    assert.equal(M.facilityRows(state, 'BWA', { desk: false })[0].title, 'Orapa mine');
    assert.match(M.NET_LABEL(false), /visible/);
    assert.doesNotMatch(M.NET_LABEL(true), /visible/);
  } finally {
    setLang('tr', { reload: false });
  }
  assert.equal(M.facilityRows(state, 'BWA', { desk: true })[0].title, 'Orapa madeni');
  assert.match(M.NET_LABEL(false), /görünen/);
});

test('S-4: Excel bildirimi tek bolumde tekil Ingilizce; salt okunur net etiketleri ortak yardimcidan', () => {
  const src = read('public/js/io/gov-import-ui.js');
  assert.match(src, /1 part of the country status was updated/); // SPEC-v37 3.1 ad
  const dlg = read('public/js/gov-dialog.js');
  assert.equal((dlg.match(/'Monthly net \(facilities and base\)'/g) || []).length, 1, 'yalniz Kriz Masasi kasa sekmesi sabit etiketi kullanir');
  assert.match(read('public/js/panels/gov-card.js'), /M\.NET_LABEL\(m\.desk, true\)/);
});
