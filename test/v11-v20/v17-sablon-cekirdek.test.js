// Nomos: kurgusal Model BM kriz haritasi. SPEC-v17 A: sablon ayiklamasinin saf cekirdegi (sunucusuz). Zararsiz bir
// egitim ve oyun yazilimi; "birlik", "esir" sozcukleri masa oyununun kurgusal sayilaridir.
// scrubTemplate (K-1: her gorunurlukte listeler bos, custom -> admin), beyaz liste (bilinmeyen ust anahtar gelmez),
// savas durumu sifirlama, taraf cizimi, bag temizligi, templateSource (tur kaynagi ve eski bicimli tur, U-12),
// templateFromSession anahtar sirasi, sessionFromTemplate (dosyadaki profil, bulten, tur, gunluk okunmaz), surum kurali.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const T = await import('../../server/template.js');
const { makeProfile } = await import('../../server/ops.js');

const P_ADMIN = 'p_admin0001';
const P_DEL = 'p_dele00001';
const P_DEL2 = 'p_dele00002';
const P_OBS = 'p_obse00001';
const G1 = 'g_grup00001';
const pt = (x, y) => ({ type: 'Point', coordinates: [x, y] });

function source() {
  return {
    id: 's_kaynak01', code: 'ABCD12', name: 'Kaynak Komite', nameEn: 'Source Committee', rev: 42, intelSalt: 'tuz-degeri',
    createdAt: 1, updatedAt: 2, savedAt: 3,
    settings: { center: [34, 36], zoom: 7, baseLayer: 'esri-imagery', labels: false, places: { enabled: false, minPop: 1000 },
      gameDate: '2026-03-01', conditions: { time: 'night', weather: 'rain' }, ozelAyar: 'gelmemeli', googleMapsKey: 'x' },
    profiles: [
      { id: P_ADMIN, username: 'kriz_kaynak', role: 'admin', passHash: 'scrypt$aaaa$bbbb', groupIds: [] },
      { id: P_DEL, username: 'lubnan', role: 'delegate', passHash: 'scrypt$cccc$dddd', groupIds: [G1] },
      { id: P_DEL2, username: 'israil', role: 'delegate', passHash: 'scrypt$eeee$ffff', groupIds: [] },
      { id: P_OBS, username: 'basin', role: 'observer', passHash: 'scrypt$gggg$hhhh', groupIds: [] },
    ],
    groups: [{ id: G1, name: 'Blok' }],
    tokens: [{ hash: 'jeton-ozeti', profileId: P_ADMIN }],
    log: [{ t: 1, by: P_ADMIN, action: 'profile:create', target: P_DEL, title: 'lubnan' }],
    bulletins: [{ id: 'b_bulten001', text: 'Gizli bülten', visibility: { mode: 'custom', allowedProfiles: [P_DEL] } }],
    snapshots: [{ id: 'n_tur000001', name: 'Tur 1', by: P_ADMIN }],
    battles: [{ id: 'bt_rapor001' }],
    timer: { endsAt: 5 },
    layers: [
      { id: 'l_acik00001', name: 'Açık', visibility: { mode: 'public', allowedProfiles: [P_DEL], allowedGroups: [G1] } },
      { id: 'l_ozel00001', name: 'Özel', visibility: { mode: 'custom', allowedProfiles: [P_DEL2], allowedGroups: [] } },
      { id: 'l_masa00001', name: 'Masa', visibility: { mode: 'admin' } },
    ],
    items: [
      // kip public, listesi dolu (K-1)
      { id: 'i_publist01', type: 'marker', layerId: 'l_acik00001', title: 'Açık liste', geometry: pt(35, 33),
        visibility: { mode: 'public', allowedProfiles: [P_DEL], allowedGroups: [G1] }, createdBy: P_ADMIN, editors: [P_DEL2] },
      // custom
      { id: 'i_custom001', type: 'marker', layerId: 'l_acik00001', title: 'Seçili', geometry: pt(35.1, 33),
        visibility: { mode: 'custom', allowedProfiles: [P_DEL2], allowedGroups: [G1] }, createdBy: P_ADMIN,
        factionId: 'f_fact00001', forces: [{ typeId: 'u_tank00001', count: 40 }], forcesHidden: true, fort: 'trench', veterancy: 2,
        ammo: 30, cutOff: true, shaken: true, battles: 3, repairs: [{ typeId: 'u_tank00001', count: 2, readyOn: '2026-03-04' }],
        recovering: [{ typeId: 'u_tank00001', count: 1, readyOn: '2026-03-05' }],
        intel: { profiles: [P_DEL], groups: [G1] }, intelNotesFor: { profiles: [], groups: [G1] }, intelInherit: true,
        status: 'damaged', linked: [{ kind: 'item', id: 'i_parti0001' }, { kind: 'item', id: 'i_publist01' }, { kind: 'country', id: 'LB' }] },
      // eski bicim: kipsiz, listesi dolu -> custom sayilir
      { id: 'i_eskibic01', type: 'label', layerId: 'l_acik00001', title: 'Eski', geometry: pt(35.2, 33),
        visibility: { allowedProfiles: [P_DEL] }, createdBy: '' },
      // inherit: ozel katmanda
      { id: 'i_inherit01', type: 'marker', layerId: 'l_ozel00001', title: 'Miras', geometry: pt(35.3, 33),
        visibility: { mode: 'inherit' }, createdBy: P_ADMIN },
      // tarafin cizimi (gelmez)
      { id: 'i_parti0001', type: 'marker', layerId: 'l_acik00001', title: 'Delege çizimi', geometry: pt(35.4, 33),
        visibility: { mode: 'custom', allowedProfiles: [P_DEL] }, createdBy: P_DEL },
      { id: 'i_gozlem001', type: 'label', layerId: 'l_acik00001', title: 'Gözlemci', geometry: pt(35.5, 33), createdBy: P_OBS },
      // silinmis hesabin cizimi: gelir, createdBy silinir
      { id: 'i_silinen01', type: 'label', layerId: 'l_acik00001', title: 'Silinmiş', geometry: pt(35.6, 33), createdBy: 'p_yokyok001' },
    ],
    countries: {
      LB: { code: 'LB', name: 'Lübnan', visibility: { mode: 'custom', allowedProfiles: [P_DEL] }, linked: [{ kind: 'item', id: 'i_parti0001' }, { kind: 'item', id: 'i_custom001' }],
        pending: { name: 'Taslak' } },
      SY: { code: 'SY', visibility: { mode: 'public', allowedGroups: [G1] } },
    },
    palette: [{ id: 'c_renk00001', name: 'Mavi', color: '#2563eb' }],
    factions: [
      { id: 'f_fact00001', name: 'Ordu A', parties: { profiles: [P_DEL], groups: [G1] }, held: [{ factionId: 'f_fact00002', count: 9 }] },
      { id: 'f_fact00002', name: 'Ordu B' },
    ],
    relations: { 'f_fact00001|f_fact00002': 'hostile' },
    unitTypes: [{ id: 'u_tank00001', name: 'Tank', category: 'tank' }],
    balance: {},
    // SPEC-v35 1.7: hukumet karti gelir; secili taraflar admin olur, delegasyon, kasa hareketleri ve islenmis gun gelmez
    govs: { LBN: { id: 'LBN', visibility: { mode: 'custom', allowedProfiles: [P_DEL], allowedGroups: [G1] }, delegation: { profiles: [P_DEL], groups: [G1] },
      currency: 'Lira', econ: { budget: 1000, gdp: 5 }, ledger: [{ date: '2026-03-01', amount: 5 }], settledThrough: '2026-03-01' } },
    views: [{ id: 'v_gorunum01', name: 'Kuzey', lat: 34, lng: 36, zoom: 8 }],
    prepared: [
      { id: 'pr_paket0001', title: 'Paket', text: 'Hazır not', visibility: { mode: 'custom', allowedProfiles: [P_DEL], allowedGroups: [G1] },
        media: [{ id: 'm_gorsel001', mime: 'image/png', bytes: 10, name: 'a.png', w: 1, h: 1 }],
        itemId: 'i_parti0001', reveal: { items: ['i_parti0001', 'i_custom001'], layers: ['l_ozel00001'] }, createdAt: 1, updatedAt: 1 },
      { id: 'pr_paket0002', title: 'Açık paket', text: 'x', visibility: { mode: 'public', allowedProfiles: [P_DEL] },
        reveal: { items: ['i_parti0001'] }, createdAt: 1, updatedAt: 1 },
    ],
  };
}
const partyIds = new Set([P_DEL, P_DEL2, P_OBS]);
const FORBIDDEN_VALUES = [P_ADMIN, P_DEL, P_DEL2, P_OBS, G1, 'lubnan', 'israil', 'basin', 'kriz_kaynak', 'scrypt$', 'jeton-ozeti', 'tuz-degeri',
  'Gizli bülten', 'ABCD12', 's_kaynak01', 'm_gorsel001', 'gelmemeli', 'Delege çizimi', 'Gözlemci'];
const FORBIDDEN_KEYS = ['passHash', 'username', 'tokens', 'profiles', 'groups', 'log', 'bulletins', 'snapshots', 'battles',
  'intelSalt', 'timer', 'held', 'parties', 'intel', 'intelNotesFor', 'intelNotes', 'intelInherit', 'media', 'savedAt', 'rev', 'ammo', 'cutOff', 'shaken', 'repairs', 'recovering'];

function keysDeep(v, out = new Set()) {
  if (Array.isArray(v)) { for (const x of v) keysDeep(x, out); return out; }
  if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.add(k); keysDeep(x, out); }
  return out;
}
function visList(doc) {
  return [...doc.layers, ...doc.items, ...Object.values(doc.countries), ...(doc.prepared || [])].map((x) => x.visibility);
}
function assertClean(doc, label) {
  const text = JSON.stringify(doc);
  for (const v of FORBIDDEN_VALUES) assert.ok(!text.includes(v), `${label}: yasak deger ${v}`);
  const keys = keysDeep(doc);
  for (const k of ['id', 'code', 'createdAt', 'updatedAt']) assert.equal(Object.prototype.hasOwnProperty.call(doc, k), false, `${label}: ust anahtar ${k}`);
  for (const k of FORBIDDEN_KEYS) assert.ok(!keys.has(k), `${label}: yasak anahtar ${k}`);
  for (const v of visList(doc)) {
    assert.notEqual(v.mode, 'custom', `${label}: custom kalmadi`);
    assert.deepEqual(v.allowedProfiles, [], `${label}: allowedProfiles bos`);
    assert.deepEqual(v.allowedGroups, [], `${label}: allowedGroups bos`);
  }
  for (const it of doc.items) {
    assert.deepEqual(it.editors, [], `${label}: editors bos`);
    assert.equal(it.createdBy, '', `${label}: createdBy bos`);
  }
}

test('surum kurali: yalniz version 2 + template true sablondur (K-12); sifreli ya da tam proje degildir', () => {
  assert.equal(T.TEMPLATE_VERSION, 2);
  const base = { format: 'zorby-map-project' };
  assert.equal(T.isTemplateProject({ ...base, version: 2, template: true }), true);
  assert.equal(T.isTemplateProject({ ...base, version: 2 }), false);
  assert.equal(T.isTemplateProject({ ...base, version: 2, template: 'true' }), false);
  assert.equal(T.isTemplateProject({ ...base, version: 1, template: true }), false);
  assert.equal(T.isTemplateProject({ ...base, version: 3, template: true }), false);
  assert.equal(T.isTemplateProject({ format: 'baska', version: 2, template: true }), false);
  assert.equal(T.isTemplateProject({ ...base, version: 2, template: true, encrypted: true }), false);
  assert.equal(T.isTemplateProject(null), false);
});

test('templateFromSession: anahtar sirasi, beyaz liste, yasak deger ve anahtar yok (K-1, beyaz liste)', () => {
  const s = source();
  const before = JSON.stringify(s);
  const { doc, dropped } = T.templateFromSession(s, { now: 123 });
  assert.equal(JSON.stringify(s), before, 'kaynak degismez');
  assert.deepEqual(Object.keys(doc), T.TEMPLATE_KEYS);
  assert.equal(doc.format, 'zorby-map-project');
  assert.equal(doc.version, 2);
  assert.equal(doc.template, true);
  assert.equal(doc.exportedAt, 123);
  assert.equal(doc.name, 'Kaynak Komite');
  assert.deepEqual(doc.source, { round: null, withDates: false });
  assert.deepEqual(Object.keys(doc.settings), ['center', 'zoom', 'baseLayer', 'labels', 'places']);
  assert.deepEqual(doc.settings.center, [34, 36]);
  assert.equal(doc.settings.baseLayer, 'esri-imagery');
  // v17 duzeltme R4-3 (SPEC-v17 3): disa aktarmada kural Kriz Masasi hesaplarindan kurulur; silinmis hesabin cizimi
  // de taraf cizimi sayilir (tasarim karari 9'un tersi, v17-duzeltme.md)
  assert.equal(dropped.partyItems, 3);
  assert.ok(!doc.items.some((x) => x.id === 'i_silinen01'), 'silinmis hesabin cizimi gelmez');
  assertClean(doc, 'disa aktarma');
});

test('scrubTemplate: her gorunurluk nesnesinde listeler bos, custom admin olur, ozgun kip korunur', () => {
  const t = T.scrubTemplate(source(), { partyIds });
  const item = (id) => t.items.find((x) => x.id === id);
  assert.equal(item('i_publist01').visibility.mode, 'public', 'public kalir (K-1: yalniz listeler bosalir)');
  assert.equal(item('i_publist01').visibility.isPublic, true);
  assert.equal(item('i_custom001').visibility.mode, 'admin');
  assert.equal(item('i_eskibic01').visibility.mode, 'admin', 'eski bicim custom sayilir, admin olur');
  assert.equal(item('i_inherit01').visibility.mode, 'inherit');
  const layer = (id) => t.layers.find((x) => x.id === id);
  assert.equal(layer('l_acik00001').visibility.mode, 'public');
  assert.equal(layer('l_ozel00001').visibility.mode, 'admin');
  assert.equal(layer('l_masa00001').visibility.mode, 'admin');
  assert.equal(t.countries.LB.visibility.mode, 'admin');
  assert.equal(t.countries.SY.visibility.mode, 'public');
  assert.deepEqual(t.countries.LB.pending, { name: 'Taslak' }, 'taslak gelir');
  assert.equal(t.prepared[0].visibility.mode, 'admin');
  assert.equal(t.prepared[1].visibility.mode, 'public');
  // SPEC-v35 1.7: kart gorunurlugu admin'e duser (varsayilan, yazilmaz); delegasyon, hareketler ve islenmis gun silinir
  assert.deepEqual(t.govs, { LBN: { id: 'LBN', currency: 'Lira', econ: { budget: 1000, gdp: 5 } } });
  for (const v of [...t.items, ...t.layers, ...Object.values(t.countries), ...t.prepared].map((x) => x.visibility)) {
    assert.deepEqual([v.allowedProfiles, v.allowedGroups], [[], []]);
  }
});

test('scrubTemplate: savas durumu ve istihbarat silinir; kuvvet duzeni, faction, tahkimat, tecrube, durum gelir', () => {
  const t = T.scrubTemplate(source(), { partyIds });
  const it = t.items.find((x) => x.id === 'i_custom001');
  for (const k of T.TEMPLATE_RESET_ITEM_FIELDS) assert.equal(Object.prototype.hasOwnProperty.call(it, k), false, k);
  assert.equal(it.factionId, 'f_fact00001');
  assert.deepEqual(it.forces, [{ typeId: 'u_tank00001', count: 40 }]);
  assert.equal(it.forcesHidden, true);
  assert.equal(it.fort, 'trench');
  assert.equal(it.veterancy, 2);
  assert.equal(it.status, 'damaged');
  const f = t.factions.find((x) => x.id === 'f_fact00001');
  assert.equal('parties' in f, false);
  assert.equal('held' in f, false);
  assert.equal(f.name, 'Ordu A');
  assert.deepEqual(t.relations, { 'f_fact00001|f_fact00002': 'hostile' });
  assert.equal(t.unitTypes[0].id, 'u_tank00001');
  assert.equal(t.palette[0].id, 'c_renk00001');
  assert.equal(t.views[0].id, 'v_gorunum01');
});

test('scrubTemplate: taraf cizimi duser ve sayilir; silinmis hesabin cizimi gelir; baglar gelmeyen ogeden temizlenir', () => {
  const t = T.scrubTemplate(source(), { partyIds });
  const ids = t.items.map((x) => x.id);
  assert.ok(!ids.includes('i_parti0001'));
  assert.ok(!ids.includes('i_gozlem001'));
  assert.ok(ids.includes('i_silinen01'));
  assert.equal(t.dropped.partyItems, 2);
  const it = t.items.find((x) => x.id === 'i_custom001');
  assert.deepEqual(it.linked, [{ kind: 'item', id: 'i_publist01' }, { kind: 'country', id: 'LB' }]);
  assert.deepEqual(t.countries.LB.linked, [{ kind: 'item', id: 'i_custom001' }]);
  assert.equal(t.prepared[0].itemId, undefined, 'gelmeyen ogeye bag silinir');
  assert.deepEqual(t.prepared[0].reveal, { items: ['i_custom001'], layers: ['l_ozel00001'] });
  assert.equal(t.prepared[1].reveal, undefined, 'bos kalan acilis listesi silinir');
  assert.equal(t.prepared[0].media, undefined, 'gorsel gelmez');
  assert.equal(t.prepared[0].text, 'Hazır not');
});

test('scrubTemplate: tarih ve kosullar yalniz istenirse; elle eklenen bilinmeyen ust anahtar gelmez', () => {
  const s = { ...source(), ileridekiAlan: { gizli: P_DEL }, settings: { ...source().settings } };
  const off = T.templateFromSession(s).doc;
  assert.equal('gameDate' in off.settings, false);
  assert.equal('conditions' in off.settings, false);
  assert.equal('ileridekiAlan' in off, false);
  const on = T.templateFromSession(s, { withDates: true }).doc;
  assert.equal(on.settings.gameDate, '2026-03-01');
  assert.deepEqual(on.settings.conditions, { time: 'night', weather: 'rain' });
  assert.deepEqual(on.source, { round: null, withDates: true });
});

test('templateSource: tur kaynagi harita icerigini turdan alir; eski bicimli turda eksik listeler bugunku halden (U-12)', () => {
  const s = source();
  const round = {
    name: 'Tur 1 sonu', nameEn: 'Round 1 end',
    data: {
      layers: s.layers, countries: {},
      items: [{ ...s.items[1], forces: [{ typeId: 'u_tank00001', count: 100 }], visibility: { mode: 'custom', allowedProfiles: [P_DEL] }, editors: [P_DEL], createdBy: P_ADMIN },
        { ...s.items[4] }],
      palette: [], factions: [], unitTypes: [], relations: {}, balance: {}, gameDate: '2026-01-01',
    },
    rawKeys: ['layers', 'items', 'countries', 'gameDate'], // eski bicim: palet, faction, birlik turu, iliski, denge yok
  };
  const { doc } = T.templateFromSession(s, { round, withDates: true });
  assert.equal(doc.items.length, 1, 'turdaki taraf cizimi de duser');
  assert.deepEqual(doc.items[0].forces, [{ typeId: 'u_tank00001', count: 100 }], 'birlik sayilari turdaki gibi');
  assert.equal(doc.items[0].visibility.mode, 'admin', 'turun verisine de ayiklama');
  assert.deepEqual(doc.items[0].editors, []);
  assert.equal(doc.items[0].factionId, 'f_fact00001', 'faction bugunku halden geldigi icin bag kalir');
  assert.equal(doc.factions.length, 2, 'eski turda faction yok: bugunku halden');
  assert.equal(doc.palette.length, 1);
  assert.equal(doc.unitTypes.length, 1);
  assert.deepEqual(doc.relations, { 'f_fact00001|f_fact00002': 'hostile' });
  assert.equal(doc.settings.gameDate, '2026-01-01', 'turun tarihi');
  // v17 duzeltme R1-6: turda kosul kaydi yoksa kosul gelmez (oynatici da turu kosulsuz gosterir)
  assert.equal(doc.settings.conditions, undefined, 'turda kosul yok: gelmez');
  assert.deepEqual(doc.source, { round: 'Tur 1 sonu', withDates: true });
  assert.deepEqual(Object.keys(doc.countries), []);
  // yeni bicimli turda listeler turdan (bos olsalar bile)
  const fresh = T.templateFromSession(s, { round: { ...round, rawKeys: Object.keys(round.data) } }).doc;
  assert.equal(fresh.factions.length, 0);
  assert.equal(fresh.items[0].factionId, undefined, 'turda faction yoksa bag temizlenir');
  assert.equal(fresh.items[0].forces, undefined, 'turda birlik turu yoksa kuvvet satiri temizlenir');
});

test('v19 il sinirlari: sablon settings.admin1 ayarini normallestirerek tasir; sablondan acilan komitede il izgarasi acik kalir', () => {
  // 1. gecis G-4: eskiden boyanmis iller geliyor, il izgarasi acik ulkeler kayboluyordu
  const src = source();
  src.settings = { ...src.settings, admin1: { tur: 'public', SYR: 'admin', IRQ: 'yanlis', XX: 'public' } };
  const { doc } = T.templateFromSession(src, { now: 1 });
  assert.deepEqual(doc.settings.admin1, { SYR: 'admin', TUR: 'public' });
  const admin = makeProfile({ username: 'il_masa', role: 'admin', passHash: 'scrypt$1111$2222', canEdit: true });
  const s = T.sessionFromTemplate(doc, { name: 'İl Şablonu', nameEn: '', admin });
  assert.deepEqual(s.settings.admin1, { SYR: 'admin', TUR: 'public' });
  // ayari olmayan kaynak: alan eklenmez
  assert.equal('admin1' in T.templateFromSession(source(), { now: 1 }).doc.settings, false);
});

// SPEC-v39 11: bilincli ekleme. Kur tablosu (kurlar ve kurgusal paralar) gelir, son degisimden onceki kur (was) duser; kartta
// borc kalemleri, bagli ekonominin capalari, fiyat endeksi, kaymalar ve sabitlenenler gelir, son tarih ozeti (model.last) duser.
test('v39: sablon settings.fx tasir (was duser); kartta loans ve model gelir, model.last sifirlanir', () => {
  const src = source();
  src.settings = { ...src.settings, fx: {
    rates: { TRY: { perUsd: 50, ref: 40, refAt: '2026-02-10', was: 40 }, EUR: { perUsd: 0.92 }, QZB: { perUsd: 12, was: 10 } },
    custom: [{ code: 'QZB', name: 'Zorbi', nameEn: 'Zorbi', symbol: 'Z' }],
  } };
  src.govs = { LBN: { ...src.govs.LBN, currency: 'TRY',
    loans: [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF' }],
    model: { v: 1, since: '2026-03-01', anc: { i: 45, pi: 20 }, price: 1.08, off: { 'welfare.stability': -1 }, pin: ['econ.inflation'],
      last: { date: '2026-04-01', d: { 'econ.gdp': [1, 2] } } } } };
  // SPEC-v40 BR-04: tarihsiz sablonda sok kapanir (yalniz perUsd) ve vadeler bosalir; tarihli sablonda ikisi de gelir
  const plain = T.scrubTemplate(src, { partyIds });
  assert.deepEqual(plain.settings.fx.rates, { EUR: { perUsd: 0.92 }, QZB: { perUsd: 12 }, TRY: { perUsd: 50 } });
  assert.deepEqual(plain.govs.LBN.loans, [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6, from: 'IMF' }]);
  src.settings.gameDate = '2026-04-01';
  const t = T.scrubTemplate(src, { partyIds, keepDates: true });
  assert.deepEqual(t.settings.fx, {
    rates: { EUR: { perUsd: 0.92 }, QZB: { perUsd: 12 }, TRY: { perUsd: 50, ref: 40, refAt: '2026-02-10' } },
    custom: [{ code: 'QZB', name: 'Zorbi', nameEn: 'Zorbi', symbol: 'Z' }],
  });
  assert.deepEqual(t.govs.LBN.loans, [{ k: 'd7q2', cur: 'USD', amount: 100000, rate: 6, due: '2031-03-01', from: 'IMF' }]);
  assert.deepEqual(t.govs.LBN.model, { v: 1, since: '2026-03-01', anc: { i: 45, pi: 20 }, price: 1.08, off: { 'welfare.stability': -1 }, pin: ['econ.inflation'] });
  assert.equal(src.govs.LBN.model.last.date, '2026-04-01', 'girdi degismez');
  // dosyadan acilan komitede tablo ve kart ayni kalir
  const { doc } = T.templateFromSession(src, { now: 1, withDates: true });
  const admin = makeProfile({ username: 'fx_masa', role: 'admin', passHash: 'scrypt$1111$2222', canEdit: true });
  const s = T.sessionFromTemplate(doc, { name: 'Kur Şablonu', nameEn: '', admin });
  assert.deepEqual(s.settings.fx, t.settings.fx);
  assert.deepEqual(s.govs.LBN.model, t.govs.LBN.model);
  // tablosu olmayan kaynak: alan eklenmez
  assert.equal('fx' in T.templateFromSession(source(), { now: 1 }).doc.settings, false);
});

test('sessionFromTemplate: dosyadaki profil, grup, gunluk, bulten, tur, rapor, jeton okunmaz; elle kirletilmis dosya temizlenir', () => {
  const dirty = { format: 'zorby-map-project', version: 2, template: true, ...source() };
  dirty.items = dirty.items.map((x) => ({ ...x, createdBy: P_DEL, editors: [P_DEL] }));
  const admin = makeProfile({ username: 'yeni_masa', role: 'admin', passHash: 'scrypt$1111$2222', canEdit: true });
  const s = T.sessionFromTemplate(dirty, { name: 'Yeni Komite', nameEn: '', admin });
  assert.notEqual(s.id, 's_kaynak01');
  assert.notEqual(s.intelSalt, 'tuz-degeri');
  assert.equal(s.code, '');
  assert.equal(s.rev, 0);
  assert.deepEqual(s.profiles.map((p) => p.id), [admin.id]);
  assert.deepEqual(s.groups, []);
  assert.deepEqual(s.log, []);
  assert.deepEqual(s.snapshots, []);
  assert.deepEqual(s.battles, []);
  assert.deepEqual(s.tokens, []);
  assert.equal(s.bulletins, undefined);
  assert.equal(s.timer, undefined);
  assert.equal(s.name, 'Yeni Komite');
  assert.equal(s.items.length, 7, 'ice aktarmada taraf bilinmez: ogeler gelir ama createdBy silinir');
  const text = JSON.stringify({ ...s, profiles: [], tokens: [] });
  for (const v of [P_DEL, P_DEL2, G1, 'jeton-ozeti', 'Gizli bülten', 'ABCD12', 'scrypt$aaaa', 'gelmemeli']) assert.ok(!text.includes(v), v);
  assert.equal(s.settings.gameDate, '2026-03-01', 'dosyada tarih varsa (dates=1 ile inmis) kalir');
  for (const it of s.items) {
    assert.notEqual(it.visibility.mode, 'custom');
    assert.deepEqual(it.editors, []);
    assert.equal(it.createdBy, '');
  }
  assert.equal(s.factions.every((f) => !('parties' in f) && !('held' in f)), true);
  assert.equal(s.prepared[0].visibility.mode, 'admin');
  assert.equal(s.views.length, 1);
});

test('templateJson: ice aktarma sinirini asan sablona iki dilli uyari eklenir', () => {
  const { doc } = T.templateFromSession(source());
  const small = T.templateJson(doc, 40 * 1024 * 1024);
  assert.equal(JSON.parse(small).tooLargeToImport, undefined);
  const big = JSON.parse(T.templateJson(doc, 2048));
  assert.ok(big.tooLargeToImport.message.includes('şablon dosyası'));
  assert.ok(big.tooLargeToImport.messageEn.includes('template file'));
  assert.equal(big.template, true);
});

test('2000 ogeli sentetik komite: uretim suresi olculur', () => {
  const s = source();
  s.items = [];
  for (let i = 0; i < 2000; i++) {
    s.items.push({ id: `i_sent${String(i).padStart(6, '0')}`, type: i % 2 ? 'marker' : 'polygon', layerId: 'l_acik00001', title: `Öğe ${i}`,
      description: 'x'.repeat(200),
      geometry: i % 2 ? pt(30 + (i % 100) / 10, 30) : { type: 'Polygon', coordinates: [[[30, 30], [31, 30], [31, 31], [30, 31], [30, 30]]] },
      visibility: { mode: i % 3 ? 'public' : 'custom', allowedProfiles: [P_DEL] }, createdBy: i % 50 ? P_ADMIN : P_DEL, editors: [P_DEL] });
  }
  const t0 = process.hrtime.bigint();
  const { doc } = T.templateFromSession(s);
  const json = T.templateJson(doc, 40 * 1024 * 1024);
  const ms = Number(process.hrtime.bigint() - t0) / 1e6;
  const admin = makeProfile({ username: 'yeni_masa', role: 'admin', passHash: 'scrypt$1111$2222' });
  const t1 = process.hrtime.bigint();
  const back = T.sessionFromTemplate(JSON.parse(json), { name: 'X', admin });
  const ms2 = Number(process.hrtime.bigint() - t1) / 1e6;
  console.log(`[olcum] 2000 oge: sablon uretimi ${ms.toFixed(1)} ms, ${(Buffer.byteLength(json) / 1024).toFixed(0)} KB; sablondan oturum ${ms2.toFixed(1)} ms`);
  assert.equal(doc.items.length, 1960);
  assert.equal(back.items.length, 1960);
  assert.ok(ms < 5000);
});
