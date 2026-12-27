// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 B: tur oynaticisinin saf cekirdegi (public/js/roundplay-core.js).
// Zararsiz arayuz kodu. Sinananlar: composeRoundState (eski bicim tur canli degerleri kullanir, raw degismez), K-4
// publicRoundView (turda acik ama canlida gizli oge yok, canlida silinmis acik oge var), K-3 stripText (sunumda tur adi
// yok), playlist, gotoOptions, dateText, keyAction, LRU onbellek, nextIndex; metinler iki dilli ve uzun tiresiz.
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
const { PUBLIC_VIEWER } = await import('../../shared/public-viewer.js');
const read = (rel) => fs.readFileSync(new URL(rel, ROOT), 'utf8');

const point = (x, y) => ({ type: 'Point', coordinates: [x, y] });
const pub = { mode: 'public' };
const adm = { mode: 'admin' };
function live() {
  return {
    session: { id: 's1', name: 'Komite', settings: { gameDate: '2027-03-01', conditions: { time: 'night', weather: 'rain' } } },
    me: { id: 'p_a', role: 'admin' },
    profiles: [{ id: 'p_a', role: 'admin' }], groups: [], bulletins: [{ id: 'b1', text: 'canli bulten', visibility: pub }], log: [], online: [],
    layers: [{ id: 'l1', name: 'K', order: 0, visibility: pub }],
    items: [
      { id: 'i_keep', layerId: 'l1', type: 'marker', geometry: point(1, 1), visibility: { mode: 'inherit' } },
      { id: 'i_now_hidden', layerId: 'l1', type: 'marker', geometry: point(2, 2), visibility: adm },
      { id: 'i_live_only', layerId: 'l1', type: 'marker', geometry: point(3, 3), visibility: { mode: 'inherit' } },
    ],
    countries: { TR: { code: 'TR', layerId: 'l1', visibility: adm, name: 'X' } },
    palette: [{ id: 'c1', order: 0, color: '#111111' }], factions: [{ id: 'f1' }], relations: { a: 1 }, unitTypes: [{ id: 'u1' }], battles: [], balance: { x: 1 },
  };
}
function round() {
  return {
    layers: [{ id: 'l1', name: 'K', order: 0, visibility: pub }],
    items: [
      { id: 'i_keep', layerId: 'l1', type: 'marker', geometry: point(9, 9), visibility: { mode: 'inherit' } },
      { id: 'i_now_hidden', layerId: 'l1', type: 'marker', geometry: point(2, 2), visibility: pub },
      { id: 'i_deleted', layerId: 'l1', type: 'marker', geometry: point(4, 4), visibility: pub },
      { id: 'i_round_admin', layerId: 'l1', type: 'marker', geometry: point(5, 5), visibility: adm },
    ],
    countries: { TR: { code: 'TR', layerId: 'l1', visibility: pub, name: 'Y' }, GR: { code: 'GR', layerId: 'l1', visibility: pub } },
    gameDate: '2027-01-15',
    conditions: { time: 'day', weather: 'fog' },
  };
}
const deepFreeze = (o) => { if (o && typeof o === 'object') { Object.freeze(o); for (const v of Object.values(o)) deepFreeze(v); } return o; };

test('composeRoundState: harita verisi turdan, profiller ve bultenler canlidan; raw degismez', () => {
  const raw = deepFreeze(live());
  const r = deepFreeze(round());
  const s = core.composeRoundState(raw, r);
  assert.deepEqual(s.items.map((i) => i.id), ['i_keep', 'i_now_hidden', 'i_deleted', 'i_round_admin']);
  assert.equal(s.countries.TR.name, 'Y');
  assert.equal(s.profiles, raw.profiles);
  assert.equal(s.bulletins, raw.bulletins);
  assert.equal(s.me, raw.me);
  assert.equal(s.session.settings.gameDate, '2027-01-15');
  assert.deepEqual(s.session.settings.conditions, { time: 'day', weather: 'fog' });
  assert.equal(raw.session.settings.gameDate, '2027-03-01', 'canli tarih degismedi');
});

test('composeRoundState: eski bicimli turda (palet, faction, birlik turu, iliski, denge, tarih yok) canli degerler', () => {
  const raw = live();
  const old = { layers: round().layers, items: round().items, countries: {} };
  const s = core.composeRoundState(raw, old);
  assert.equal(s.palette, raw.palette);
  assert.equal(s.factions, raw.factions);
  assert.equal(s.unitTypes, raw.unitTypes);
  assert.equal(s.relations, raw.relations);
  assert.equal(s.balance, raw.balance);
  assert.equal(s.battles, raw.battles);
  assert.equal(s.session.settings.gameDate, '', 'tarih anahtari yoksa tarih bos (canli tarih yaniltir)');
  assert.equal('conditions' in s.session.settings, false);
  assert.equal(core.dateText(old), 'Oyun tarihi kaydedilmemiş');
  // data null: canli durumun kendisi
  assert.equal(core.composeRoundState(raw, null), raw);
});

test('K-4 publicRoundView: turda acik ve canlida gizli oge yok; canlida silinmis acik oge var; turda gizli yok', () => {
  const v = core.publicRoundView(live(), round(), PUBLIC_VIEWER);
  const ids = v.items.map((i) => i.id).sort();
  assert.deepEqual(ids, ['i_deleted', 'i_keep']);
  assert.ok(!ids.includes('i_now_hidden'), 'sonradan gizlenen oge projeksiyonda yeniden cikmaz');
  assert.ok(!ids.includes('i_round_admin'));
  assert.deepEqual(v.items.find((i) => i.id === 'i_keep').geometry.coordinates, [9, 9], 'turdaki konum');
  // ulke: TR turda acik ama canlida gizli -> yok; GR canlida yok -> turdaki haliyle
  assert.deepEqual(Object.keys(v.countries).sort(), ['GR']);
  // sunum suzgecinden gecti: Kriz Masasina ozel alanlar yok
  assert.equal(v.session.intelSalt, undefined);
});

test('K-4: canlida gizlenen katman ve icindeki ogeler projeksiyonda yok', () => {
  const raw = live();
  raw.layers = [{ id: 'l1', name: 'K', order: 0, visibility: adm }];
  raw.items = raw.items.map((i) => ({ ...i, visibility: { mode: 'inherit' } }));
  const v = core.publicRoundView(raw, round(), PUBLIC_VIEWER);
  assert.deepEqual(v.layers, []);
  assert.deepEqual(v.items, []);
  assert.deepEqual(v.countries, {});
});

test('K-3 stripText: sunumda tur adi yok, notr "Kayıtlı tur n / m"; sunum disinda ad ve sira', () => {
  const r = { id: 'snap_aaaaaa', name: 'GIZLI OPERASYON ADI', nameEn: 'SECRET OP' };
  const p = core.stripText(r, { presenting: true, n: 2, m: 3 });
  assert.equal(p, 'Kayıt 2 / 3');
  assert.ok(!p.includes('GIZLI OPERASYON ADI'));
  assert.equal(core.stripText(r, { presenting: false, n: 2, m: 3 }), 'GIZLI OPERASYON ADI (2/3), salt okunur önizleme');
  assert.equal(core.stripText(null, { presenting: true }), 'Şimdi');
  assert.match(core.stripText(null, {}), /^Şimdi \(canlı harita\)/);
  const steps = core.playlist([{ ...r, createdAt: 1 }, { id: 'snap_bbbbbb', name: 'Ikinci gizli', createdAt: 2 }]).steps;
  const opts = core.gotoOptions(steps, { presenting: true });
  assert.deepEqual(opts.map((o) => o.label), ['Kayıt 1', 'Kayıt 2', 'Şimdi']);
  assert.ok(!JSON.stringify(opts).includes('GIZLI'), 'sunumda "Tura git" yalniz numara');
  assert.match(core.gotoOptions(steps).map((o) => o.label).join('|'), /GIZLI OPERASYON ADI/);
});

test('playlist: otomatik ve dosyasiz turlar disarida, eskiden yeniye, sonda Simdi, atlanan sayisi', () => {
  const list = [
    { id: 'snap_c', name: 'C', createdAt: 30 },
    { id: 'snap_a', name: 'A', createdAt: 10 },
    { id: 'snap_auto', name: 'Geri yükleme öncesi', createdAt: 15 },
    { id: 'snap_auto2', name: 'x', auto: true, createdAt: 16 },
    { id: 'snap_m', name: 'M', createdAt: 20, missing: true },
    { id: 'snap_b', name: 'B', createdAt: 30 },
  ];
  const p = core.playlist(list);
  assert.deepEqual(p.steps.map((s) => s.key), ['snap_a', 'snap_c', 'snap_b', 'now']);
  assert.equal(p.rounds, 3);
  assert.equal(p.skipped, 1);
  assert.deepEqual(core.playlist([]).steps.map((s) => s.key), ['now']);
});

test('dateText: formatGameDate ve kosullar; Simdi adiminda oturum ayari', () => {
  assert.equal(core.dateText({ gameDate: '2027-01-15', conditions: { time: 'night', weather: 'rain' } }), '15/01/2027 · Gece · Yağmurlu');
  assert.equal(core.dateText({ gameDate: '2027-01-15' }), '15/01/2027');
  assert.equal(core.dateText(null, { settings: { gameDate: '2027-03-01' } }), '01/03/2027');
});

test('keyAction: oklar, PageUp/PageDown, Home/End, Esc; yazi kutusunda ve Ctrl ile null', () => {
  const k = (key, extra = {}) => core.keyAction({ key, target: { tagName: 'DIV' }, ...extra });
  assert.equal(k('ArrowLeft'), 'prev');
  assert.equal(k('PageUp'), 'prev');
  assert.equal(k('ArrowRight'), 'next');
  assert.equal(k('PageDown'), 'next');
  assert.equal(k('Home'), 'first');
  assert.equal(k('End'), 'last');
  assert.equal(k('Escape'), 'exit');
  assert.equal(k('a'), null);
  assert.equal(k('ArrowRight', { ctrlKey: true }), null);
  assert.equal(k('ArrowRight', { target: { tagName: 'INPUT' } }), null);
  assert.equal(k('ArrowRight', { target: { tagName: 'select' } }), null);
});

test('createRoundCache: en cok 3, LRU sirasi, clear', () => {
  const c = core.createRoundCache();
  c.set('a', 1); c.set('b', 2); c.set('c', 3);
  assert.equal(c.get('a'), 1); // a en yeni
  c.set('d', 4);
  assert.deepEqual(c.keys(), ['c', 'a', 'd']);
  assert.equal(c.has('b'), false);
  c.clear();
  assert.equal(c.size, 0);
  assert.equal(core.CACHE_MAX, 3);
});

test('nextIndex: bozuk adim atlanir; sinirda -1', () => {
  const steps = [{ key: 'a' }, { key: 'b' }, { key: 'c' }, { key: 'now' }];
  assert.equal(core.nextIndex(steps, 0, 1, new Set(['b'])), 2);
  assert.equal(core.nextIndex(steps, 2, -1, new Set(['b'])), 0);
  assert.equal(core.nextIndex(steps, 0, -1), -1);
  assert.equal(core.nextIndex(steps, 3, 1), -1);
});

test('kaynak: cekirdek DOM ve store kullanmaz; metinler t(tr, en) ve uzun tire yok', () => {
  const src = read('public/js/roundplay-core.js');
  assert.doesNotMatch(src, /document\.|window\.|from '\.\/store\.js'/);
  assert.doesNotMatch(src, /—/);
  assert.match(src.split('\n')[0], /^\/\/ Nomos: kurgusal Model BM kriz haritasi\./);
});
