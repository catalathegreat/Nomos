// Nomos: kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. SPEC-v22 2.10 (23 Kasim karari "Saysin onu da"):
// savas bilancosu ucak gemisinin TANIMLI hava grubunun kalici kayiplarini (dusurulen ve batan gemiyle giden) geminin
// tarafina arac kaybi olarak yazar. Soyut hava grubu (v21, her catismada tam baslar) bilancoya girmez. Hava grubu olmayan
// her raporda bilanco 23 Kasim kopyasiyla (test/fixtures/casualty-2026-11-23) bayt bayt aynidir. Sayilar oyun puanidir.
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

const { tallyReports, tallyText } = await import('../../shared/casualty.js');
const old = await import('../fixtures/casualty-2026-11-23/casualty.js');
const R = await import('../../server/chronicle-render.js');
const { collectChronicle } = await import('../../server/chronicle.js');
const { simulateBattle } = await import('../../shared/combat.js');
const { unitCategory } = await import('../../shared/units.js');
const { applyOp, newSessionData, makeProfile } = await import('../../server/ops.js');
const { scenarios } = await import('../yardimcilar/savas-senaryo.js');

const FA = { id: 'f_aaaaaa', name: 'Mavi Filo', order: 0 };
const FB = { id: 'f_bbbbbb', name: 'Kızıl Kıyı', order: 1 };
const FACTIONS = [FA, FB];

const cvLine = (lost = 0) => ({ typeId: 't_cv0001', name: 'Görev Gemisi', category: 'carrier', before: 1, after: 1 - lost, lost });
const tank = (lost) => ({ typeId: 't_tank01', name: 'Tank', category: 'tank', before: 20, after: 20 - lost, lost });
const kami = (lost, spent) => ({ typeId: 't_kam001', name: 'Kamikaze', category: 'loitering_munition', before: 30, after: 30 - lost, lost, spent });
const emb = (typeId, category, aboard, lost, withShip = 0) => ({
  typeId, name: typeId, category, aboard, launched: aboard, lost, ...(withShip ? { withShip } : {}), inflicted: 0,
});
// report.carrier satiri (SPEC-v22 2.6). embarked yoksa v21 soyut hava grubu satiri
function deck(itemId, side, embarked, extra = {}) {
  const lost = (embarked || []).reduce((n, e) => n + e.lost, 0);
  const withShip = (embarked || []).reduce((n, e) => n + (e.withShip || 0), 0);
  return {
    itemId, typeId: 't_cv0001', name: 'Görev Gemisi', side, aircraft: 10, flown: 2, lost, ...(withShip ? { withShip } : {}), inflicted: 5,
    ...(embarked ? { embarked } : {}), ...extra,
  };
}
function report({ id = 'b_aaaaaa', applied = true, createdAt = 500, a, b, basis, carrier, unitFactions, mode } = {}) {
  const all = [...a.units, ...b.units].map((u) => u.itemId);
  return {
    id, createdAt, applied, ...(applied ? { appliedAt: 1000 } : {}), ...(mode ? { mode } : {}),
    conditions: { time: 'day', weather: 'clear' },
    sides: [{ key: 'A', factions: a.factions, units: a.units }, { key: 'B', factions: b.factions, units: b.units }],
    basis: (basis || all).map((itemId) => ({ itemId, lat: 0, lng: 0, lines: [] })),
    ...(unitFactions ? { unitFactions } : {}),
    ...(carrier ? { carrier } : {}),
  };
}
const row = (t, fid) => t.rows.find((r) => r.factionId === fid);
// Ucak gemisi A yaninda (i_ship01), hedef B yaninda tank
const wingReport = (embarked, over = {}) => report({
  a: { factions: [FA], units: [{ itemId: 'i_ship01', lines: [cvLine(over.shipLost || 0)] }] },
  b: { factions: [FB], units: [{ itemId: 'i_tank01', lines: [tank(2)] }] },
  carrier: [deck('i_ship01', 'A', embarked)],
  ...over,
});

// ---------------------------------------------------------------- hesap

test('tanimli hava grubu: dusurulen savas ucagi, helikopter ve IHA geminin tarafina arac kaybi (kalici, onarima giden yok)', () => {
  const t = tallyReports([wingReport([emb('f35', 'fighter', 20, 3), emb('heli', 'helicopter', 6, 1), emb('uav', 'drone', 4, 2)])], { factions: FACTIONS });
  const a = row(t, FA.id);
  assert.equal(a.vehicles, 6, '3 + 1 + 2 hava araci');
  assert.equal(a.airWing, 6, 'arac kaybinin hava grubundan gelen payi');
  assert.equal(a.damaged, 0, 'hava grubunda hasarli kavrami yok');
  assert.equal(a.personnel, 0);
  assert.equal(row(t, FB.id).vehicles, 2);
  assert.equal('airWing' in row(t, FB.id), false, 'hava grubu kaybi olmayan satirda alan yok');
  assert.equal(t.totals.vehicles, 8);
  assert.equal(t.totals.airWing, 6);
});

test('batan gemiyle giden (withShip) hava araci da sayilir; gemi kaybi ayrica gemi satirindan', () => {
  const t = tallyReports([wingReport([emb('f35', 'fighter', 20, 2, 9), emb('heli', 'helicopter', 6, 0, 3)], { shipLost: 1 })], { factions: FACTIONS });
  const a = row(t, FA.id);
  assert.equal(a.airWing, 14, '2 dusen + 9 + 3 gemiyle giden');
  assert.equal(a.vehicles, 15, 'gemi 1 + hava araclari 14');
  // Kayip gemideki sayiyi asamaz (bozuk satir savunmasi)
  const odd = tallyReports([wingReport([emb('f35', 'fighter', 5, 4, 4)])], { factions: FACTIONS });
  assert.equal(row(odd, FA.id).airWing, 5);
});

test('soyut hava grubu (embarked yok) bilancoya girmez: kayip kalici degil, eski bilancoyla bayt bayt ayni', () => {
  const r = wingReport(null);
  r.carrier[0].lost = 4;
  r.carrier[0].withShip = 2;
  const t = tallyReports([r], { factions: FACTIONS });
  assert.equal(row(t, FA.id), undefined, 'gemi kayip vermedi, soyut grup sayilmadi');
  assert.equal(JSON.stringify(t), JSON.stringify(old.tallyReports([r], { factions: FACTIONS })));
  // Ayni raporda tanimli ve soyut gemi: yalniz tanimli sayilir
  const mix = wingReport([emb('f35', 'fighter', 10, 2)]);
  mix.sides[0].units.push({ itemId: 'i_ship02', lines: [cvLine(0)] });
  mix.basis.push({ itemId: 'i_ship02', lat: 0, lng: 0, lines: [] });
  mix.carrier.push({ ...deck('i_ship02', 'A', null), lost: 7 });
  assert.equal(row(tallyReports([mix], { factions: FACTIONS }), FA.id).airWing, 2);
});

test('basis disi ikonun hava grubu sayilmaz; basis icindeki karsilayan (screen) gemi sayilir, tarafi rol kuraliyla', () => {
  const screenUnit = { itemId: 'i_scr001', role: 'screen', lines: [cvLine(0)] };
  const mk = (basis) => report({
    mode: 'strike',
    a: { factions: [FA], units: [{ itemId: 'i_tank02', lines: [tank(1)] }] },
    b: { factions: [FB], units: [{ itemId: 'i_tank01', lines: [tank(2)] }, screenUnit] },
    basis,
    unitFactions: { i_tank02: FA.id, i_tank01: FB.id, ...(basis.includes('i_scr001') ? { i_scr001: FB.id } : {}) },
    carrier: [deck('i_scr001', 'B', [emb('f35', 'fighter', 12, 3)], { role: 'screen' })],
  });
  const out = tallyReports([mk(['i_tank02', 'i_tank01'])], { factions: FACTIONS });
  assert.equal(row(out, FB.id).vehicles, 2, 'haritaya yazilmayan gemi: hava grubu kaybi da yok');
  assert.equal('airWing' in out.totals, false);
  const inside = tallyReports([mk(['i_tank02', 'i_tank01', 'i_scr001'])], { factions: FACTIONS });
  assert.equal(row(inside, FB.id).airWing, 3);
  assert.equal(row(inside, FB.id).vehicles, 5);
  // Gemi raporun birim tablosunda yoksa: yan anahtari ve rol kurali (bugunku taraf once)
  const loose = mk(['i_tank02', 'i_tank01', 'i_scr001']);
  loose.sides[1].units = loose.sides[1].units.filter((u) => u.itemId !== 'i_scr001');
  delete loose.unitFactions.i_scr001;
  const t2 = tallyReports([loose], { factions: FACTIONS, itemFactions: new Map([['i_scr001', FA.id]]) });
  assert.equal(row(t2, FA.id).airWing, 3, 'rol tasiyan birimde ikonun bugunku tarafi yandan once');
  const t3 = tallyReports([loose], { factions: FACTIONS });
  assert.equal(row(t3, FB.id).airWing, 3, 'bugunku taraf yoksa yanin tek tarafi');
  // Gozlemci rolu sayilmaz (birim kuraliyla ayni)
  const obs = mk(['i_tank02', 'i_tank01', 'i_scr001']);
  obs.sides[1].units[1] = { ...screenUnit, role: 'observer' };
  obs.carrier[0].role = 'observer';
  assert.equal(row(tallyReports([obs], { factions: FACTIONS }), FB.id).airWing, undefined);
});

test('uygulanmamis ve aralik disi rapor sayilmaz; ayni gemi satiri iki kez gecerse bir kez; only suzgeci', () => {
  const w = [emb('f35', 'fighter', 20, 3)];
  const t = tallyReports([wingReport(w, { applied: false })], { factions: FACTIONS });
  assert.equal(t.rows.length, 0);
  assert.equal(t.unapplied, 1);
  const out = tallyReports([wingReport(w)], { factions: FACTIONS, range: { kind: 'time', from: 1000, to: null } });
  assert.equal(out.rows.length, 0);
  assert.equal(out.outOfRange, 1);
  const twice = wingReport(w);
  twice.carrier.push(structuredClone(twice.carrier[0]));
  assert.equal(row(tallyReports([twice], { factions: FACTIONS }), FA.id).airWing, 3);
  const onlyB = tallyReports([wingReport(w)], { factions: FACTIONS, only: new Set([FB.id]) });
  assert.equal(row(onlyB, FA.id), undefined);
  assert.equal('airWing' in onlyB.totals, false);
  // Bilinmeyen ya da gemiye binemeyen kategori sayilmaz
  const bad = tallyReports([wingReport([emb('x', 'bomber', 5, 2), emb('y', 'nope', 5, 2), emb('f35', 'fighter', 5, 1)])], { factions: FACTIONS });
  assert.equal(row(bad, FA.id).airWing, 1);
});

test('kamikaze harcanmasi yine kayba girmez; hava grubu kaybi yaninda ayri sayilir', () => {
  const r = wingReport([emb('f35', 'fighter', 10, 2)]);
  r.sides[0].units[0].lines.push(kami(12, 12));
  const a = row(tallyReports([r], { factions: FACTIONS }), FA.id);
  assert.equal(a.vehicles, 2);
  assert.equal(a.airWing, 2);
});

test('eski ve hava grupsuz raporlar: 600 motor raporunda (soyut ucak gemili dahil) bilanco ve metin 23 Kasim kopyasiyla bayt bayt ayni', () => {
  const heavy = ['carrier', 'fighter', 'sam', 'tank', 'loitering_munition', 'missile_ship', 'helicopter', 'drone', 'infantry'].map(unitCategory);
  const reports = [...scenarios(300), ...scenarios(300, heavy)].map((input, i) => {
    const r = simulateBattle(structuredClone(input));
    const units = input.sides.flatMap((s) => s.units);
    return {
      ...r, id: `b_${String(i).padStart(6, '0')}`, createdAt: i + 1, applied: i % 7 !== 3, ...(i % 7 !== 3 ? { appliedAt: i + 2 } : {}),
      basis: units.filter((u) => u.role !== 'screen' || i % 2).map((u) => ({ itemId: u.itemId, lat: 0, lng: 0, lines: [] })),
      unitFactions: Object.fromEntries(units.map((u) => [u.itemId, u.factionId])),
    };
  });
  const withAbstract = reports.filter((r) => Array.isArray(r.carrier) && r.carrier.length).length;
  assert.ok(withAbstract > 40, `soyut hava grubu satirli rapor ${withAbstract}`);
  const factions = [{ id: 'fa', name: 'A', order: 0 }, { id: 'fb', name: 'B', order: 1 }];
  for (let k = 0; k < reports.length; k += 50) {
    const slice = reports.slice(0, k + 50);
    const now = tallyReports(slice, { factions });
    const was = old.tallyReports(slice, { factions });
    assert.equal(JSON.stringify(now), JSON.stringify(was));
    assert.equal(tallyText(now), old.tallyText(was));
    assert.equal(R.renderTally(now, { lang: 'tr' }), R.renderTally(was, { lang: 'tr' }));
  }
  assert.ok(tallyReports(reports, { factions }).totals.vehicles > 0);
});

// ---------------------------------------------------------------- metin

test('tallyText: hava grubu payi iki dilde arac kaybinin yaninda; hava grubu yoksa metin eskisiyle ayni', () => {
  const t = tallyReports([wingReport([emb('f35', 'fighter', 20, 3), emb('heli', 'helicopter', 6, 0, 3)], { shipLost: 1, gameDate: undefined })], { factions: FACTIONS });
  const text = tallyText(t);
  assert.match(text, /Mavi Filo: 7 araç kaybı \(uçak gemisi hava grubundan 6 hava aracı dahil\)/);
  assert.match(text, /Mavi Filo: 7 vehicles lost \(incl\. 6 carrier air wing aircraft\)/);
  assert.match(text, /Kızıl Kıyı: 2 araç kaybı\n/, 'hava grubu kaybi olmayan tarafta ek yok');
  const one = tallyText(tallyReports([report({
    a: { factions: [FA], units: [{ itemId: 'i_ship01', lines: [cvLine(0)] }] }, b: { factions: [FB], units: [] },
    carrier: [deck('i_ship01', 'A', [emb('f35', 'fighter', 4, 1)])],
  })], { factions: FACTIONS }));
  assert.match(one, /Mavi Filo: 1 araç kaybı \(uçak gemisi hava grubundan 1 hava aracı dahil\)/);
  assert.match(one, /Mavi Filo: 1 vehicle lost \(incl\. 1 carrier air wing aircraft\)/);
  const plain = wingReport(null);
  assert.equal(tallyText(tallyReports([plain], { factions: FACTIONS })), old.tallyText(old.tallyReports([plain], { factions: FACTIONS })));
});

test('kronoloji: Kriz Masasi arsivinde bilanco tablosunun altinda iki dilli not; hava grubu yoksa ve herkese acik kipte yok', () => {
  const t = tallyReports([wingReport([emb('f35', 'fighter', 20, 3), emb('uav', 'drone', 4, 1)])], { factions: FACTIONS });
  const tr = R.renderTally(t, { lang: 'tr' });
  const en = R.renderTally(t, { lang: 'en' });
  assert.match(tr, /<p class="line">Araç kaybına uçak gemisi hava gruplarından düşürülen ya da batan gemiyle giden 4 hava aracı dahildir\. Hava grubu seçilmemiş gemilerin soyut hava grubu kalıcı olmadığından sayılmaz\.<\/p>/);
  assert.match(en, /<p class="line">Vehicles lost include 4 aircraft from carrier air wings, shot down or lost with their ship\. The abstract air wing of a carrier without a chosen air wing is not permanent and is not counted\.<\/p>/);
  assert.ok(tr.indexOf('</table>') < tr.indexOf('hava aracı dahildir'), 'not tablonun altinda');
  const plain = tallyReports([wingReport(null)], { factions: FACTIONS });
  assert.equal(R.renderTally(plain, { lang: 'tr' }).includes('hava aracı dahildir'), false);
  // Sunucu kronolojisi: arsiv kipinde bilanco, herkese acik kipte bilanco yok (gizlilik degismedi)
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = newSessionData({ name: 'Kronoloji', admin });
  s.factions = FACTIONS.map((f) => ({ ...f }));
  s.battles = [wingReport([emb('f35', 'fighter', 20, 5)])];
  const all = collectChronicle(s, { scope: 'all', lang: 'en' });
  assert.equal(all.tally.totals.airWing, 5);
  assert.match(R.renderTally(all.tally, { lang: 'en' }), /include 5 aircraft from carrier air wings/);
  assert.equal(collectChronicle(s, { scope: 'public', lang: 'en' }).tally, null);
});

// ---------------------------------------------------------------- sunucu ucdan uca

test('sunucu: battle:apply ile gemiden kalici dusen hava araci sayisi bilancodaki hava grubu payina esit', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = newSessionData({ name: 'Hava grubu bilancosu', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const mkType = (unitType) => run('unitType:create', { unitType }).data.unitType;
  const cv = mkType({ name: 'Görev Gemisi', category: 'carrier', airWingMax: 30 });
  const su = mkType({ name: 'Su-33', category: 'fighter', scores: { stealth: 0, countermeasures: 0, maneuver: 10, health: 20 } });
  const heli = mkType({ name: 'Ka-27', category: 'helicopter' });
  const tankT = mkType({ name: 'Tank', category: 'tank' });
  const sam = mkType({ name: 'SAM', category: 'sam' });
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  const shipIt = mk({ title: 'Görev Grubu', factionId: fa.id, forces: [{ typeId: cv.id, count: 1, embarked: [{ typeId: su.id, count: 20 }, { typeId: heli.id, count: 6 }] }] }, 0);
  const armor = mk({ title: 'Zırhlı', factionId: fb.id, forces: [{ typeId: tankT.id, count: 20 }, { typeId: sam.id, count: 6 }] }, 60);
  const ctx = { simulate: simulateBattle };
  let rep = null;
  for (let seed = 1; seed <= 20 && !rep; seed++) {
    const r = run('battle:simulate', { sideA: [shipIt.id], sideB: [armor.id], seed }, ctx).data.battle;
    if (r.carrier && r.carrier[0].lost > 0) rep = r;
  }
  assert.ok(rep, 'senaryo: hava savunmasi hava araci dusurdu');
  const tallyOf = () => tallyReports(s.battles, { factions: s.factions });
  assert.equal(tallyOf().counted, 0, 'deneme simulasyonlari sayilmaz');
  const wingSum = (it) => it.forces[0].embarked.reduce((n, e) => n + e.count, 0);
  const before = wingSum(s.items.find((x) => x.id === shipIt.id));
  run('battle:apply', { id: rep.id });
  const left = wingSum(s.items.find((x) => x.id === shipIt.id));
  const t = tallyOf();
  assert.equal(t.counted, 1);
  const a = t.rows.find((x) => x.factionId === fa.id);
  assert.equal(a.airWing, before - left, 'bilanco haritadaki kalici kayba esit');
  assert.equal(a.vehicles, before - left, 'gemi batmadi: arac kaybi yalniz hava araclari');
  assert.match(tallyText(t), new RegExp(`Mavi: ${a.personnel} kayıp \\(.*bunun ${a.crew} kişisi araç, uçak ve gemi mürettebatı\\), ${before - left} araç kaybı \\(uçak gemisi hava grubundan ${before - left} hava aracı dahil\\)`));
});

// Dogrulama notlari N-1 ve N-3: hava grubu notu buyut penceresinde de cikar; kronoloji notu soyut grubun neden
// sayilmadigini da soyler (panel notuyla ayni anlam, iki dilde)
test('bilanco hava: buyut penceresi ayni hava grubu notunu tasir; kronoloji notu soyut grup gerekcesini yazar (N-1, N-3)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../public/js/panels/war-tally.js', import.meta.url), 'utf8');
  const win = src.slice(src.indexOf('export function openTallyWindow'), src.indexOf('function select('));
  assert.match(win, /airWingNote\(tally\)/, 'buyut penceresi notu ekler');
  const sec = src.slice(src.indexOf('export function tallySection'));
  assert.match(sec, /airWingNote\(tally\)/, 'bolum ayni yardimciyi kullanir');
  const chr = fs.readFileSync(new URL('../../server/chronicle-render.js', import.meta.url), 'utf8');
  assert.match(chr, /tallyAirWing: '[^']*soyut hava grubu kalıcı olmadığından sayılmaz\.'/, 'TR gerekce');
  assert.match(chr, /tallyAirWing: '[^']*abstract air wing[^']*not counted\.'/, 'EN gerekce');
});
