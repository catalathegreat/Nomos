// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi. SPEC-v21 denetiminin 1. gecis duzeltmeleri
// (docs/denetim/v21-2026-11-22/duzeltme.md): hava grubu raporu ve batan gemi (M-1), yerdeki kamikaze muhimmati (M-2),
// kalan muhimmatli ikonun sonucu (M-3), adim sayisindan bagimsiz onleme (M-4), geminin kamikaze onlemesi (M-5), ucak
// gemisinin sensor erisimi (M-6), hedef geminin yakin savunmasi (M-7), perdeleyen elektronik harp (M-8), ucaga ates eden
// savunmanin payi (M-9), MANPADS (U-2), cephanesiz ucak gemisi vurusu (U-3); 3. gecis: karadaki ucak gemisinin hava grubu
// (DG-1), elektronik harbin kamikaze isabetine etkisi (DG-2). Kartlar ve sayilar oyun dengesidir, gercek
// silah verisi yoktur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import {
  simulateBattle, KAMIKAZE_INTERCEPT, KAMIKAZE_SHARED_FIRE, CARRIER_SENSOR_KM, CARRIER_CIWS_KM, CARRIER_FLAK, KAMIKAZE_JAM_ACC,
} from '../../shared/combat.js';
import { defaultScores } from '../../shared/units.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';

const ROOT = new URL('../../', import.meta.url);
const src = (rel) => readFileSync(new URL(rel, ROOT), 'utf8').replace(/\r\n/g, '\n');

const KM = 111.19; // ekvatorda bir boylam derecesi
const card = (id, category, scores = {}, over = {}) => ({
  id, name: id, category, scores: { ...defaultScores(category), ...scores }, multiplier: 1, rangeKm: null, targets: null, ...over,
});
const lines = (spec) => Object.entries(spec).map(([typeId, count]) => ({ typeId, count }));
const unit = (itemId, km, spec, extra = {}) => ({
  itemId, title: itemId, factionId: `f${itemId[0]}`, lat: 0, lng: km / KM, lines: lines(spec), ...extra,
});
const unitOf = (r, itemId) => r.sides.flatMap((s) => s.units).find((u) => u.itemId === itemId);
const lineOf = (r, itemId, typeId) => unitOf(r, itemId).lines.find((l) => l.typeId === typeId);
const TYPES = [
  card('cv', 'carrier'), card('cvz', 'carrier', { command: 0, damage: 0 }), card('tank', 'tank'), card('inf', 'infantry'),
  card('sam', 'sam'), card('aa', 'aa_gun'), card('mp', 'manpads'), card('radar', 'radar'), card('jet', 'fighter'),
  card('ms', 'missile_ship'), card('ws', 'warship'), card('art', 'artillery'), card('bomb', 'bomber'),
  card('ew', 'ew', { jamming: 100 }), card('kam', 'loitering_munition'), card('kam5', 'loitering_munition', {}, { rangeKm: 5 }),
  card('kamcm', 'loitering_munition', { countermeasures: 100 }), card('kam0', 'loitering_munition', { countermeasures: 0 }),
];
const battle = (A, B, opts = {}) => simulateBattle({
  sides: [{ key: 'A', posture: opts.postureA || 'attack', units: A }, { key: 'B', posture: opts.postureB || 'defend', units: B }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 6, seed: opts.seed ?? 1, ...(opts.balance ? { balance: opts.balance } : {}),
  ...(opts.terrain ? { terrain: opts.terrain } : {}),
});
const strike = (A, B, opts = {}) => simulateBattle({
  mode: 'strike', approach: opts.approach || 'standoff',
  sides: [{ key: 'A', posture: 'attack', units: A }, { key: 'B', posture: 'defend', units: B }],
  unitTypes: opts.types || TYPES, rounds: opts.rounds ?? 1, seed: opts.seed ?? 1, ...(opts.balance ? { balance: opts.balance } : {}),
  ...(opts.terrain ? { terrain: opts.terrain } : {}),
});
const avg = (n, fn) => { let sum = 0; for (let i = 1; i <= n; i++) sum += fn(i); return sum / n; };
const allNotes = (r) => r.notes.map((n) => n.tr).join('\n');

// ---------------------------------------------------------------- M-1

test('M-1: hava grubu raporu tablodaki gemiyle tutarli; saglam gemide withShip yok, batan gemide lost + withShip = aircraft', () => {
  let intact = 0;
  let sunk = 0;
  for (let seed = 1; seed <= 40; seed++) {
    for (const A of [{ ms: 4 }, { ms: 4, kam: 40 }, { ms: 12 }, { ms: 30 }]) {
      const r = battle([unit('a0', 0, A)], [unit('b0', 50, { cv: 1, inf: 50 })], { seed });
      const ship = lineOf(r, 'b0', 'cv');
      const w = (r.carrier || []).find((x) => x.itemId === 'b0');
      if (!w) continue;
      assert.ok(w.lost >= 0 && w.lost <= w.aircraft);
      if (ship.after === ship.before) {
        intact += 1;
        assert.equal(w.withShip, undefined, `tohum ${seed}: gemi saglam, ucak gemiyle gitmedi`);
        assert.equal(allNotes(r).includes('batan gemiyle'), false);
      }
      if (ship.after === 0) {
        sunk += 1;
        assert.equal(w.lost + (w.withShip || 0), w.aircraft, `tohum ${seed}: batan geminin ucaklarinin hepsi yazilir`);
      }
    }
  }
  assert.ok(intact > 20 && sunk > 5, `saglam ${intact}, batan ${sunk}`);
});

// ---------------------------------------------------------------- M-2

test('M-2: normal catismada firlatilmamis kamikaze stogu yerde arac gibi vurulur; harcanan ayri, kayip notu var', () => {
  const r = battle([unit('a0', 0, { art: 40, tank: 30 })], [unit('b0', 20, { kam5: 30 })]);
  const l = lineOf(r, 'b0', 'kam5');
  assert.ok(l.lost > 0, `yerdeki muhimmat vuruldu (${l.lost})`);
  assert.equal(l.spent, undefined, 'menzil disi: hic firlatilmadi, harcama yok');
  assert.notEqual(r.summary.text, 'Kayıp olmadı: birlikler birbirine ulaşamadı.');
  assert.ok(r.notes.some((n) => n.tr.startsWith('Yerdeki kamikaze İHA: b0 / kam5') && n.en.startsWith('Kamikaze drones on the ground: b0 / kam5')));
  // Yerde vurulan muhimmat kayiptir: battle:apply ikonu yok edilmis yazar (bilanco spent disini kayip sayar)
  if (l.after === 0) assert.deepEqual(r.replay.ends, [{ itemId: 'b0', fate: 'destroyed' }]);
  // Uzaktan vurusta vuranin muhimmati hedef olmaz (eski kural): savunma yalniz kamikaze adiminda onler
  const s = strike([unit('a0', 0, { kam: 20 })], [unit('b0', 40, { tank: 10, aa: 6 })]);
  const k = lineOf(s, 'a0', 'kam');
  assert.equal(k.lost, k.spent, 'vuranin kaybi yalniz harcamadir');
});

test('M-2: kamikaze dusmanin yerdeki muhimmatini da hedefler; harcanan + yerde vurulan = tablo kaybi', () => {
  const r = battle([unit('a0', 0, { kam: 20 })], [unit('b0', 30, { kam5: 30 })]);
  const a = lineOf(r, 'a0', 'kam');
  const b = lineOf(r, 'b0', 'kam5');
  assert.equal(a.spent, 20, 'a0 butun muhimmatini firlatti');
  assert.ok(b.lost > 0 && b.spent === undefined, 'b0 stogu yerde vuruldu');
});

// ---------------------------------------------------------------- M-3

test('M-3: kalan muhimmati olan ikon yok edilmis gorunmez (raporda ve animasyonda haritayla ayni)', () => {
  for (const seed of [1, 2, 3]) {
    const r = battle([unit('a0', 0, { kamcm: 30, inf: 3 })], [unit('b0', 3, { tank: 40, art: 20, inf: 400 })],
      { seed, postureA: 'defend', postureB: 'attack' });
    const k = lineOf(r, 'a0', 'kamcm');
    assert.equal(lineOf(r, 'a0', 'inf').after, 0);
    if (k.after > 0) {
      assert.equal(r.sides[0].wiped, false, `tohum ${seed}: muhimmat kaldi`);
      assert.equal(r.replay.ends.some((e) => e.itemId === 'a0' && e.fate === 'destroyed'), false);
    }
  }
});

test('M-3: sunucu: kalan muhimmatli ikon uygulaninca yasar, rapor ve harita ayni seyi soyler', () => {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' });
  const s = newSessionData({ name: 'Kamikaze', admin });
  const run = (kind, payload = {}, ctx) => applyOp(s, admin, { kind, ...payload }, ctx);
  const open = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer;
  const fa = run('faction:create', { faction: { name: 'Mavi' } }).data.faction;
  const fb = run('faction:create', { faction: { name: 'Kızıl' } }).data.faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  const type = (name, category, scores) => run('unitType:create', { unitType: { name, category, ...(scores ? { scores } : {}) } }).data.unitType;
  const kam = type('Kamikaze', 'loitering_munition', { countermeasures: 100 });
  const inf = type('Piyade', 'infantry');
  const tank = type('Tank', 'tank');
  const art = type('Obüs', 'artillery');
  const mk = (extra, km) => run('item:create', { item: { type: 'marker', layerId: open.id, geometry: { type: 'Point', coordinates: [35 + km / 92.2, 33.9] }, ...extra } }).data.item;
  const a = mk({ title: 'A', factionId: fa.id, forces: [{ typeId: kam.id, count: 30 }, { typeId: inf.id, count: 3 }] }, 0);
  const b = mk({ title: 'B', factionId: fb.id, forces: [{ typeId: tank.id, count: 40 }, { typeId: art.id, count: 20 }, { typeId: inf.id, count: 400 }] }, 3);
  const report = run('battle:simulate', { sideA: [a.id], sideB: [b.id], rounds: 6, seed: 1, postureA: 'defend', postureB: 'attack' }, { simulate: simulateBattle }).data.battle;
  const left = report.sides[0].units[0].lines.find((l) => l.typeId === kam.id).after;
  run('battle:apply', { id: report.id });
  const it = s.items.find((x) => x.id === a.id);
  const destroyed = report.replay.ends.some((e) => e.itemId === a.id && e.fate === 'destroyed');
  assert.equal(destroyed, it.status === 'destroyed', 'animasyon ve harita ayni sonucu soyler');
  if (left > 0) assert.notEqual(it.status, 'destroyed');
});

// ---------------------------------------------------------------- M-4

test('M-4: kamikaze onleme orani catismanin adim sayisindan bagimsiz (varsayilan 6 adimda eski deger)', () => {
  for (const def of [{ aa: 6 }, { sam: 8, radar: 1 }, { aa: 3, sam: 3, radar: 1 }]) {
    const share = (rounds) => {
      let down = 0;
      let sent = 0;
      for (let seed = 1; seed <= 6; seed++) {
        const k = battle([unit('a0', 0, { kam: 40 })], [unit('b0', 40, { tank: 100, inf: 500, ...def })], { rounds, seed }).kamikaze[0];
        down += k.downed;
        sent += k.sent;
      }
      return down / sent;
    };
    const ref = share(6);
    for (const rounds of [1, 3, 12, 20]) {
      assert.ok(Math.abs(share(rounds) - ref) <= 0.06, `${JSON.stringify(def)}: ${rounds} adim ${share(rounds).toFixed(2)}, 6 adim ${ref.toFixed(2)}`);
    }
  }
});

// ---------------------------------------------------------------- M-5

test('M-5: gemi ve ucak gemisi kamikazeyi dusurur (gemi birkac ucaksavar esdegeri)', () => {
  assert.ok(KAMIKAZE_INTERCEPT.ship >= 3 * KAMIKAZE_INTERCEPT.aa_gun);
  const down = (def) => avg(10, (seed) => strike([unit('a0', 0, { kam: 20 })], [unit('b0', 50, def)], { seed }).kamikaze[0].downed);
  const aa = down({ aa: 1, tank: 1 });
  assert.ok(down({ cv: 1 }) > aa, `ucak gemisi ${down({ cv: 1 })} > 1 ucaksavar ${aa}`);
  assert.ok(down({ ws: 1 }) >= aa, `savas gemisi ${down({ ws: 1 })} >= 1 ucaksavar ${aa}`);
  const two = avg(6, (seed) => battle([unit('a0', 0, { kam: 40 })], [unit('b0', 40, { ws: 2 })], { seed }).kamikaze[0].downed);
  assert.ok(two >= 4, `2 savas gemisi 6 adimda ${two}`);
});

// ---------------------------------------------------------------- M-6

test('M-6: ucak gemisinin ag sensoru erisimi CARRIER_SENSOR_KM; 600 km hava grubu menzili gozcu olmaz', () => {
  assert.equal(CARRIER_SENSOR_KM, 150);
  const hits = (extra) => {
    let lost = 0;
    let blind = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const r = battle([unit('a0', 0, { art: 20 }), ...extra], [unit('b0', 28, { tank: 30 })], { seed });
      lost += lineOf(r, 'b0', 'tank').lost;
      if (r.notes.some((n) => n.tr.includes('Gözcüsüz'))) blind += 1;
    }
    return { lost, blind };
  };
  const alone = hits([]);
  const far = hits([unit('a1', -500, { cvz: 1 })]);
  const near = hits([unit('a1', -100, { cvz: 1 })]);
  assert.equal(far.blind, alone.blind, '500 km gerideki gemi gozcu degil');
  assert.ok(Math.abs(far.lost - alone.lost) <= 3, `uzak gemi ${far.lost} / yalniz ${alone.lost}`);
  assert.ok(near.lost > alone.lost * 1.5 && near.blind === 0, 'erisim icindeki gemi (fuze gemisi gibi) gozcu olur');
});

// ---------------------------------------------------------------- M-7

test('M-7: uzaktan vurusun hedefindeki ucak gemisi yakin savunmasiyla dalan ucaga karsilik verir; uzaktan atisa yetismez', () => {
  assert.equal(CARRIER_FLAK, 0.8);
  const loss = (approach) => avg(10, (seed) => lineOf(strike([unit('a0', 0, { jet: 12 })], [unit('b0', 150, { cv: 1 })], { seed, rounds: 3, approach }), 'a0', 'jet').lost);
  assert.ok(loss('close') > 0, `yakindan saldiri: ucak kaybi ${loss('close')}`);
  assert.equal(loss('standoff'), 0, `uzaktan atis: yakin savunma (${CARRIER_CIWS_KM} km) yetismez`);
  // Normal catismada da gemi kendisine dalan ucaga ates eder; menzil disi notu yazdirmaz
  const r = battle([unit('a0', 0, { bomb: 6 })], [unit('b0', 200, { cvz: 1 })]);
  assert.equal(r.notes.some((n) => n.tr.includes('b0 / cvz') && n.tr.includes('menzil')), false);
});

// ---------------------------------------------------------------- M-8

test('M-8: kamikaze eklemek perdeleyen elektronik harbi vuranin radarina islemez; muhimmati yine karistirir', () => {
  const B = (kam) => [
    unit('b0', 60, { tank: 10, sam: 2 }),
    unit('g', 30, { ew: 1 }, { role: 'screen', factionId: 'fb' }),
  ];
  const A = (kam) => [unit('a0', 0, { bomb: 6, radar: 1, ...(kam ? { kam0: 2 } : {}) })];
  const types = [...TYPES, card('kam0', 'loitering_munition', { countermeasures: 0 })];
  const r = strike(A(true), B(true), { approach: 'close', types });
  assert.equal(r.notes.some((n) => n.tr.startsWith('Elektronik harp: g')), false, 'vuranin radari karistirilmadi');
  assert.ok((r.kamikaze || [])[0].jammed > 0, 'muhimmat karistirildi');
});

// ---------------------------------------------------------------- M-9

test('M-9: ayni adimda ucaga ates eden savunmanin kamikaze kapasitesi KAMIKAZE_SHARED_FIRE payina iner', () => {
  assert.equal(KAMIKAZE_SHARED_FIRE, 0.5);
  // Hasari 0 olan ucaklar ucaksavari yok etmez: fark yalniz ayni adimda ucaga atilan atesten gelir
  const types = [...TYPES, card('jet0', 'fighter', { damage: 0 })];
  const down = (A) => avg(6, (seed) => battle(A, [unit('b0', 40, { tank: 30, aa: 6 })], { seed, types }).kamikaze[0].downed);
  const only = down([unit('a0', 0, { kam: 40 })]);
  const mixed = down([unit('a0', 0, { kam: 40 }), unit('a1', 0, { jet0: 6 })]);
  assert.ok(mixed < only * 0.75, `ucakla birlikte ${mixed} < yalniz kamikaze ${only}`);
});

// ---------------------------------------------------------------- U-2

test('U-2: MANPADS kamikazeye karsi elemani basina SAM\'dan verimli, ucaksavardan az (istek ve arayuz metniyle ayni)', () => {
  assert.ok(KAMIKAZE_INTERCEPT.aa_gun > KAMIKAZE_INTERCEPT.manpads && KAMIKAZE_INTERCEPT.manpads > KAMIKAZE_INTERCEPT.sam);
  const down = (def) => avg(6, (seed) => battle([unit('a0', 0, { kam: 30 })], [unit('b0', 40, { tank: 20, radar: 1, ...def })], { seed }).kamikaze[0].downed);
  assert.ok(down({ mp: 4 }) > down({ sam: 4 }), `MANPADS ${down({ mp: 4 })} > SAM ${down({ sam: 4 })}`);
});

// ---------------------------------------------------------------- U-3

test('U-3: hava grubu cephanesizlikten kalkmadiysa saldiri adi "Uçak gemisi hava saldırısı" olmaz', () => {
  const dry = strike([unit('a0', 0, { cv: 1 }, { ammo: 0 })], [unit('b0', 100, { tank: 10 })]);
  assert.equal(dry.attack, undefined);
  assert.ok(dry.summary.text.startsWith('Vuruş gerçekleşmedi'));
  const wet = strike([unit('a0', 0, { cv: 1 })], [unit('b0', 100, { tank: 10 })]);
  assert.equal(wet.attack, 'carrier');
});

// ---------------------------------------------------------------- arayuz ve belge (U-1, U-4..U-7)

test('U-1: dar ekranda kamikaze ve hava grubu tablolari kart olur; sayilar etiketiyle (data-label)', () => {
  const css = src('public/css/war.css');
  const media = css.slice(css.indexOf('@media (max-width: 720px)'));
  assert.ok(/\.rep-cards thead \{ display: none; \}/.test(media));
  assert.ok(media.includes('content: attr(data-label)'));
  const js = src('public/js/battle.js');
  // SPEC-v22: ucak gemisinin tur tur hava grubu tablosu da kart sinifi tasir (uc tablo); SPEC-v40 3: roket ve fuze onleme tablosu dorduncu
  assert.equal((js.match(/el\('table\.rep-table\.rep-cards'/g) || []).length, 4, 'dort tablo da kart sinifi tasir');
  assert.equal((js.match(/el\('td\.num', \{ 'data-label': head\[i \+ 1\] \}/g) || []).length, 4);
});

test('U-5: sifirdan kamikaze turunun varsayilan adi "/" tasimaz', async () => {
  const { categoryName } = await import('../../shared/given-names.js');
  assert.deepEqual(categoryName('loitering_munition'), { name: 'Kamikaze İHA', nameEn: 'Kamikaze drone' });
});

test('U-6: bulten taslagi kamikaze sayilarini tasimaz, ekrandaki ozet tasir', async () => {
  const { newsText } = await import('../../shared/civil.js');
  const r = strike([unit('a0', 0, { kam: 12 })], [unit('b0', 40, { tank: 20, inf: 200 })]);
  assert.ok(r.summary.text.includes('Kamikaze İHA: 12 gönderildi') && r.summary.textEn.includes('Kamikaze drones: 12 sent'));
  const news = newsText({ report: r, civilians: [] });
  assert.equal(news.tr.includes('gönderildi'), false, news.tr);
  assert.equal(news.en.includes('Kamikaze drones'), false, news.en);
  assert.ok(news.tr.includes('kamikaze saldırısı yaptı'), 'saldiri cumlesi kalir');
});

test('U-4, U-7: kilavuz cephane ve ikon kurali; kart ve kilavuz MANPADS sirasi kodla ayni', () => {
  const tr = src('docs/tr/KILAVUZ.md');
  const en = src('docs/en/MANUAL.md');
  assert.ok(tr.includes('Hava grubu uçak gibi cephane harcar') && en.includes('The air wing spends ammunition like aircraft'));
  assert.ok(tr.includes('pencere\nikonu seçtirir, silah türünü değil') || tr.includes('ikonu seçtirir, silah türünü değil'));
  assert.ok(en.includes('the window picks the icon, not the'));
  const war = src('public/js/panels/war.js');
  assert.ok(war.includes('Uçaksavar en çok, MANPADS ondan az, SAM daha az önler'));
  assert.ok(war.includes('Hava grubu uçak gibi cephane harcar; gemiyi ayrı bir deniz ikonunda tutun.'));
});

// ---------------------------------------------------------------- katalog verisi (V-1..V-10)

test('V: katalog duzeltmeleri hazir katalogda (kaynakli arastirma dosyasindan uretildi)', () => {
  const kat = JSON.parse(src('public/data/katalog.json'));
  const rec = (id) => kat.records.find((r) => r.id === id);
  assert.equal(kat.count, 1001); // v22: 984 + 17 gemi konuslu hava araci (docs/katalog/denetim-v22.md)
  const fiber = rec('loitering-munition-fpv-fiber-ua');
  assert.ok(fiber, 'V-1: Bati fiber optik FPV');
  assert.deepEqual([fiber.bloc, fiber.origin, fiber.serviceFrom], ['west', 'UA', 2025]);
  assert.deepEqual(fiber.scores, rec('loitering-munition-fpv-fiber-ru').scores, 'V-1: Rus kaydiyla ayni bant');
  assert.equal(rec('loitering-munition-shahed-131').serviceFrom, 2019, 'V-4');
  assert.equal(rec('carrier-kiev').serviceTo, 1993, 'V-5');
  assert.equal(rec('carrier-garibaldi').serviceTo, null, 'V-6');
  assert.ok(rec('carrier-garibaldi').desc.includes('KRI Sriwijaya'));
  assert.equal(rec('loitering-munition-phoenix-ghost').rangeKm, 120, 'V-7');
  assert.equal(rec('carrier-tarawa').rangeKm, rec('fighter-av-8b').rangeKm, 'V-7: Tarawa AV-8B yaricapi');
  assert.deepEqual(['carrier-wasp', 'carrier-america', 'carrier-charles-de-gaulle', 'carrier-queen-elizabeth', 'carrier-fujian']
    .map((id) => rec(id).scores.speed), [35, 35, 48, 45, 62], 'V-8');
  assert.equal(rec('carrier-cavour').serviceFrom, 2008, 'V-9');
  assert.equal(rec('carrier-essex-scb27').serviceFrom, 1950, 'V-9');
  for (const id of ['carrier-izumo', 'carrier-hyuga']) assert.ok(/sensör ve savunma/.test(rec(id).desc), `V-3: ${id}`);
  const std = src('docs/katalog/STANDART.md');
  assert.ok(std.includes('Helikopter gemisi ilkesi') && std.includes('pasif radar arayıcısı 50-60') && std.includes('F/A-18 720-740'));
  for (const f of ['drone', 'warship']) {
    const fp = new URL(`../docs/katalog/arastirma/${f}.notlar.md`, import.meta.url);
    if (existsSync(fp)) assert.ok(src(`docs/katalog/arastirma/${f}.notlar.md`).includes('> v21 öncesi durum'), `V-10: ${f}`);
  }
});

// 2. gecis (D-1): public/css/war.css depoya CRLF satir sonlariyla girmisti; v21 eklemesi dosyayi LF'ye cevirmis, butun
// dosya degismis gorunuyordu. Genel kural satir sonlarini korumaktir: her satir CRLF ile biter, tek basina LF kalmaz.
test('D-1: war.css satir sonlari CRLF olarak korunur', () => {
  const raw = readFileSync(new URL('public/css/war.css', ROOT), 'utf8');
  const lf = (raw.match(/\n/g) || []).length;
  const crlf = (raw.match(/\r\n/g) || []).length;
  assert.ok(lf > 400, 'dosya bos ya da kisa degil');
  assert.equal(crlf, lf, 'her satir sonu CRLF');
  assert.ok(!/\r(?!\n)/.test(raw), 'tek basina CR yok');
  assert.ok(raw.includes('.rep-cards'), 'v21 eklemesi yerinde');
});

// ---------------------------------------------------------------- 3. gecis: DG-1, DG-2

// Gemi ile karsi ikon arasindaki arazi kaydi: waterKm 0 ve gemi tarafinda su yok (gemi karada); waterA true gemi denizde
const shore = (a, b, waterA) => ({ [`${a}|${b}`]: { available: true, distanceKm: 50, waterKm: waterA ? 50 : 0, waterA: !!waterA } });
const SEA = { seaBlocks: 1 };

test('DG-1: seaBlocks 1 iken karadaki ucak gemisinin hava grubu kalkmaz: ucus, gorulme, kayip ve "saldirdi" notu yok', () => {
  for (const B of [{ tank: 10 }, { tank: 10, sam: 6, radar: 1 }]) {
    const r = battle([unit('a1', 0, { cv: 1 })], [unit('b1', 50, B)], { rounds: 4, balance: SEA, terrain: shore('a1', 'b1') });
    assert.equal((r.carrier || []).length, 0, 'hava grubu satiri yok');
    assert.equal(r.attack, undefined);
    assert.equal(lineOf(r, 'b1', 'tank').lost, 0);
    const text = allNotes(r);
    assert.equal(text.includes('hava saldırısı'), false, text);
    assert.equal(text.includes('hava grubu 4'), false, 'gorulme ya da tespit notu yok');
    assert.ok(text.includes('Karadaki gemi') && text.includes('hava grubu da kalkmadı'), text);
    const en = r.notes.map((n) => n.en).join('\n');
    assert.ok(en.includes('air wing did not take off either'), en);
  }
  // Ayni gemi denizde (gemi tarafinda su) ya da kural kapaliyken hava grubu kalkar ve vurur
  const atSea = battle([unit('a1', 0, { cv: 1 })], [unit('b1', 50, { tank: 10 })], { rounds: 4, balance: SEA, terrain: shore('a1', 'b1', true) });
  assert.ok(atSea.carrier[0].flown > 0 && lineOf(atSea, 'b1', 'tank').lost > 0);
  const off = battle([unit('a1', 0, { cv: 1 })], [unit('b1', 50, { tank: 10 })], { rounds: 4, balance: { seaBlocks: 0 }, terrain: shore('a1', 'b1') });
  assert.ok(off.carrier[0].flown > 0 && lineOf(off, 'b1', 'tank').lost > 0);
  assert.equal(allNotes(off).includes('Karadaki gemi'), false);
  // Gemisiz karadaki savas gemisinin notu eskisi gibi: hava grubu cumlesi yok
  const ws = battle([unit('a1', 0, { ws: 2 })], [unit('b1', 50, { tank: 10 })], { rounds: 4, balance: SEA, terrain: shore('a1', 'b1') });
  assert.ok(allNotes(ws).includes('Karadaki gemi') && !allNotes(ws).includes('hava grubu'));
});

test('DG-1: karadaki ucak gemisinin hava grubu kamikazeyi karsilamaz; uzaktan vurusta hava grubu kalkmaz', () => {
  const kami = (terrain) => (battle([unit('a1', 0, { kam: 30 })], [unit('b1', 50, { cv: 1 })], { balance: SEA, terrain }).kamikaze || [])[0];
  assert.equal(kami(shore('b1', 'a1')).downed, 0, 'karadaki gemi ve yerdeki hava grubu dusurmez');
  assert.ok(kami(shore('b1', 'a1', true)).downed > 0, 'denizdeki gemi ve hava grubu dusurur');
  const r = strike([unit('a1', 0, { cv: 1 })], [unit('b1', 100, { tank: 10 })], { balance: SEA, terrain: shore('a1', 'b1') });
  assert.equal(r.attack, undefined);
  assert.equal((r.carrier || []).length, 0);
  assert.ok(r.summary.text.startsWith('Vuruş gerçekleşmedi'), r.summary.text);
  const wet = strike([unit('a1', 0, { cv: 1 })], [unit('b1', 100, { tank: 10 })], { balance: SEA, terrain: shore('a1', 'b1', true) });
  assert.equal(wet.attack, 'carrier');
});

test('DG-2: elektronik harp kamikazenin isabetini de dusurur: isabet eden muhimmat basina kayip KAMIKAZE_JAM_ACC kadar azalir', () => {
  // EW ikonu muhimmat menzilinin (100 km) disinda; yakinda iken yolu karistirma alaninda (80 km), uzakta iken degil.
  // Hedef ikon iki durumda da ayni, boylece isabet basina kayip yalniz karistirmanin isabete etkisini olcer
  const run = (ewKm) => {
    let hit = 0;
    let lost = 0;
    let jammed = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const r = battle([unit('a0', 0, { kam0: 60 })], [unit('b0', 90, { tank: 40 }), unit('b1', ewKm, { ew: 2 })], { seed });
      const k = r.kamikaze.find((x) => x.typeId === 'kam0');
      hit += k.hit;
      jammed += k.jammed;
      lost += lineOf(r, 'b0', 'tank').lost;
      assert.equal(lineOf(r, 'b1', 'ew').lost, 0, 'EW hedef olmadi');
    }
    return { hit, lost, jammed, per: lost / hit };
  };
  const near = run(160);
  const far = run(400);
  assert.ok(near.jammed > 0 && far.jammed === 0, `yakin ${near.jammed}, uzak ${far.jammed}`);
  assert.ok(near.hit < far.hit, 'ulasan sayisi da duser (KAMIKAZE_JAM_LOSS)');
  const ratio = near.per / far.per;
  assert.ok(KAMIKAZE_JAM_ACC > 0);
  // Karistirma puani 1 (jamming 100, karsi tedbir 0): beklenen oran 1 - KAMIKAZE_JAM_ACC; yuvarlama payi ile
  assert.ok(Math.abs(ratio - (1 - KAMIKAZE_JAM_ACC)) < 0.12, `isabet basina kayip orani ${ratio.toFixed(3)}`);
});
