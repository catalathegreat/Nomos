// SPEC-v15 4, kol B: savas bilancosu saf hesabi (shared/casualty.js tallyReports, tallyText). Kurgusal Model BM kriz
// haritasi masa oyunu; "kayip", "esir" oyunun soyut puanlaridir. Burada cift sayim tuzaklari (uygulanmamis rapor,
// basis disi perdeleyici, ayni ikon iki kez), taraf cozum sirasi, sivil kaybin ates eden yana yazilmasi, aralik uc
// kurallari ve iki dilli metin sinanir.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { tallyReports, tallyText, UNKNOWN_FACTION } = await import('../../shared/casualty.js');
const { attackerIndex } = await import('../../shared/civil.js');
const { BULLETIN_TEXT_MAX } = await import('../../shared/bulletins.js');

const FA = { id: 'f_aaaaaa', name: 'Lübnan Ordusu', order: 0 };
const FB = { id: 'f_bbbbbb', name: 'Kuzey Milisleri', order: 1 };
const FC = { id: 'f_cccccc', name: 'Deniz Kuvveti', order: 2 };
const FACTIONS = [FB, FA, FC]; // sira order alanindan gelir, dizi sirasindan degil

const inf = (lost, extra = {}) => ({ typeId: 't_inf001', name: 'Piyade', category: 'infantry', before: 100, after: 100 - lost, lost, ...extra });
const tank = (lost, damaged = 0) => ({ typeId: 't_tank01', name: 'Tank', category: 'tank', before: 20, after: 20 - lost, lost, ...(damaged ? { damaged } : {}) });
const jet = (lost, damaged = 0) => ({ typeId: 't_jet001', name: 'Jet', category: 'fighter', before: 8, after: 8 - lost, lost, ...(damaged ? { damaged } : {}) });
const ship = (lost) => ({ typeId: 't_ship01', name: 'Gemi', category: 'warship', before: 3, after: 3 - lost, lost });

// Yeni girdili (kayip turlu) rapor: conditions alani tasir
function report({ id = 'b_aaaaaa', applied = true, appliedAt = 1000, createdAt = 500, gameDate, a, b, basis, unitFactions, civilians, mode, typed = true } = {}) {
  const sides = [
    { key: 'A', factions: a.factions, units: a.units },
    { key: 'B', factions: b.factions, units: b.units },
  ];
  const all = [...a.units, ...b.units].map((u) => u.itemId);
  return {
    id, createdAt, applied, ...(applied && appliedAt !== undefined ? { appliedAt } : {}),
    ...(gameDate ? { gameDate } : {}), ...(mode ? { mode } : {}),
    ...(typed ? { conditions: { time: 'day', weather: 'clear' } } : {}),
    sides,
    basis: (basis || all).map((itemId) => ({ itemId, lat: 0, lng: 0, lines: [] })),
    ...(unitFactions ? { unitFactions } : {}),
    ...(civilians ? { civilians } : {}),
  };
}

const simple = (over = {}) => report({
  a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(10, { killed: 4, wounded: 5, captured: 1 }), tank(3, 1)] }] },
  b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [inf(7, { wounded: 2, captured: 3 }), jet(2), ship(1)] }] },
  ...over,
});

const row = (tally, fid) => tally.rows.find((r) => r.factionId === fid);

test('yalniz uygulanmis rapor sayilir; deneme simulasyonlari unapplied olarak bildirilir', () => {
  const t = tallyReports([simple(), simple({ id: 'b_bbbbbb', applied: false }), simple({ id: 'b_cccccc', applied: false })], { factions: FACTIONS });
  assert.equal(t.counted, 1);
  assert.equal(t.unapplied, 2);
  assert.equal(row(t, FA.id).personnel, 10, 'ayni catismanin uc denemesi tek kez sayilir');
});

test('piyade: killed once alandan, yoksa lost - wounded - captured; arac/ucak/gemi kalici kayip lost - damaged', () => {
  const t = tallyReports([simple()], { factions: FACTIONS });
  assert.deepEqual(
    (({ personnel, killed, wounded, captured, vehicles, damaged }) => ({ personnel, killed, wounded, captured, vehicles, damaged }))(row(t, FA.id)),
    { personnel: 10, killed: 4, wounded: 5, captured: 1, vehicles: 2, damaged: 1 });
  const b = row(t, FB.id);
  assert.equal(b.killed, 2, 'killed alani yok: 7 - 2 - 3');
  assert.equal(b.vehicles, 3, 'ucak ve gemi arac kaybina dahil');
  assert.equal(t.totals.personnel, 17);
  assert.equal(t.totals.killed + t.totals.wounded + t.totals.captured, 17, 'Olu + Yarali + Esir = Kayip');
  // killed alani varken hesap degil alan okunur (alan tutarsiz olsa bile)
  const odd = tallyReports([report({ a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(10, { killed: 9, wounded: 5 })] }] }, b: { factions: [FB], units: [] } })]);
  assert.equal(row(odd, FA.id).killed, 9);
});

test('yalniz basis ikonlarinin kaybi sayilir: haritaya yazilmayan perdeleyici tabloya girmez', () => {
  const r = report({
    mode: 'strike',
    a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [jet(1)] }] },
    b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [tank(2)] }, { itemId: 'i_bbbbb2', role: 'screen', lines: [tank(5)] }] },
    basis: ['i_aaaaa1', 'i_bbbbb1'],
  });
  const t = tallyReports([r], { factions: FACTIONS });
  assert.equal(row(t, FB.id).vehicles, 2);
  assert.equal(t.totals.vehicles, 3);
});

test('ayni ikon raporda iki kez gecerse bir kez sayilir; gozcu sayilmaz', () => {
  const u = { itemId: 'i_aaaaa1', lines: [inf(6, { killed: 6 })] };
  const r = report({ a: { factions: [FA], units: [u, u, { itemId: 'i_aaaaa2', role: 'observer', lines: [inf(3)] }] }, b: { factions: [FB], units: [] } });
  assert.equal(tallyReports([r]).totals.personnel, 6);
});

test('taraf cozumu: unitFactions > yanin tek tarafi > ikonun bugunku tarafi > belirsiz', () => {
  const units = [{ itemId: 'i_aaaaa1', lines: [inf(1, { killed: 1 })] }, { itemId: 'i_aaaaa2', lines: [inf(2, { killed: 2 })] }];
  // 1) damga yanin tek tarafini da yener (faction degistiren ikon: simulasyon ani)
  let t = tallyReports([report({ a: { factions: [FA], units }, b: { factions: [FB], units: [] }, unitFactions: { i_aaaaa1: FC.id } })], { factions: FACTIONS });
  assert.equal(row(t, FC.id).personnel, 1);
  assert.equal(row(t, FA.id).personnel, 2);
  // 2) damga yok, yanin tek tarafi ikonun bugunku tarafini yener
  t = tallyReports([report({ a: { factions: [FA], units }, b: { factions: [FB], units: [] } })], { factions: FACTIONS, itemFactions: new Map([['i_aaaaa1', FC.id]]) });
  assert.equal(row(t, FA.id).personnel, 3);
  // 3) cok tarafli yan: ikonun bugunku tarafi; 4) ikon silinmis: belirsiz satiri, toplam korunur
  t = tallyReports([report({ a: { factions: [FA, FC], units }, b: { factions: [FB], units: [] } })], { factions: FACTIONS, itemFactions: { i_aaaaa1: FC.id } });
  assert.equal(row(t, FC.id).personnel, 1);
  assert.equal(row(t, UNKNOWN_FACTION).personnel, 2);
  assert.equal(t.rows[t.rows.length - 1].factionId, UNKNOWN_FACTION, 'belirsiz satiri en sonda');
  assert.equal(t.rows[t.rows.length - 1].unknown, true);
  assert.equal(t.totals.personnel, 3);
});

test('rol tasiyan birim (onleme ucagi) yan listesindeki tek tarafa degil bugunku tarafina yazilir', () => {
  const r = report({
    mode: 'strike',
    a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [jet(1)] }] },
    b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [tank(1)] }, { itemId: 'i_ccccc1', role: 'screen', lines: [jet(2)] }] },
  });
  const t = tallyReports([r], { factions: FACTIONS, itemFactions: new Map([['i_ccccc1', FC.id]]) });
  assert.equal(row(t, FC.id).vehicles, 2);
  assert.equal(row(t, FB.id).vehicles, 1);
  // bugunku tarafi da yoksa yanin tek tarafi
  assert.equal(row(tallyReports([r], { factions: FACTIONS }), FB.id).vehicles, 3);
});

test('turu ayrilmamis eski rapor: Kayip sutunu sayar, untypedPersonnel ve untypedReports artar', () => {
  const r = report({ typed: false, a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(12)] }] }, b: { factions: [FB], units: [] } });
  const t = tallyReports([r, simple({ id: 'b_bbbbbb' })], { factions: FACTIONS });
  const a = row(t, FA.id);
  assert.equal(a.personnel, 22);
  assert.equal(a.untypedPersonnel, 12);
  assert.equal(a.killed, 4);
  assert.equal(t.untypedReports, 1);
});

test('sivil kayip ates eden yana: by alani, by yokken attackerIndex yedegi, cok tarafli yanda ortak satiri', () => {
  attackerIndex({ sides: [] }, {}); // disa verildi
  const base = {
    a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(1, { killed: 1 })] }] },
    b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [inf(1, { killed: 1 })] }] },
  };
  // by: 'B' -> B tarafi ates etti
  let t = tallyReports([report({ ...base, civilians: [{ itemId: 'i_aaaaa1', place: 'X', casualties: 9, by: 'B' }] })], { factions: FACTIONS });
  assert.equal(row(t, FB.id).civilians, 9);
  // by yok, catisma: hedef ikonun karsi yani (i_bbbbb1 B'de -> A ates etti)
  t = tallyReports([report({ ...base, civilians: [{ itemId: 'i_bbbbb1', casualties: 4.9 }] })], { factions: FACTIONS });
  assert.equal(row(t, FA.id).civilians, 4, 'tam sayiya iner');
  // vurus: by yoksa hep A
  t = tallyReports([report({ ...base, mode: 'strike', civilians: [{ itemId: 'i_aaaaa1', casualties: 3 }] })], { factions: FACTIONS });
  assert.equal(row(t, FA.id).civilians, 3);
  // A yaninda iki taraf: ortak satiri; personel satirlari ayrik kalir
  const multi = report({
    a: { factions: [FA, FC], units: [{ itemId: 'i_aaaaa1', lines: [inf(1, { killed: 1 })] }, { itemId: 'i_ccccc1', lines: [tank(1)] }] },
    b: base.b,
    unitFactions: { i_aaaaa1: FA.id, i_ccccc1: FC.id, i_bbbbb1: FB.id },
    civilians: [{ itemId: 'i_bbbbb1', casualties: 7, by: 'A' }],
  });
  t = tallyReports([multi, multi], { factions: FACTIONS });
  assert.deepEqual(t.joint.map((j) => [j.factionIds, j.civilians]), [[[FA.id, FC.id], 14]]);
  assert.deepEqual(t.joint[0].names.map((n) => n.name), [FA.name, FC.name]);
  assert.equal(row(t, FA.id).civilians, 0);
  assert.equal(t.totals.civilians, 14, 'ortak satir toplama girer');
});

test('zaman araligi: from < t <= to, appliedAt yoksa createdAt, ikisi yoksa oturumun basi', () => {
  const r1 = simple({ id: 'b_000001', appliedAt: 100 });
  const r2 = simple({ id: 'b_000002', appliedAt: 200 });
  const r3 = simple({ id: 'b_000003', createdAt: 300 });
  delete r3.appliedAt;
  const r4 = simple({ id: 'b_000004' });
  delete r4.appliedAt;
  delete r4.createdAt;
  const list = [r1, r2, r3, r4];
  assert.equal(tallyReports(list, { range: { kind: 'all' } }).counted, 4);
  assert.equal(tallyReports(list, { range: { kind: 'time', from: 100, to: 200 } }).counted, 1, 'tam from aninda uygulanan onceki tura aittir');
  assert.equal(tallyReports(list, { range: { kind: 'time', from: 100, to: null } }).counted, 2);
  assert.equal(tallyReports(list, { range: { kind: 'time', from: null, to: 200 } }).counted, 3, 'oturumun basi 0 dahil');
  assert.equal(tallyReports(list, { range: { kind: 'time', from: 250, to: null } }).counted, 1, 'createdAt yedegi');
  const t = tallyReports(list, { range: { kind: 'time', from: 0, to: null } });
  assert.equal(t.counted, 3);
  assert.equal(t.outOfRange, 1);
});

test('oyun tarihi araligi iki uc dahil; tarihsiz rapor noDate; firstDate/lastDate yalniz sayilanlardan', () => {
  const list = [
    simple({ id: 'b_000001', gameDate: '2026-03-11' }),
    simple({ id: 'b_000002', gameDate: '2026-03-12' }),
    simple({ id: 'b_000003', gameDate: '2026-03-13' }),
    simple({ id: 'b_000004', gameDate: '2026-03-14' }),
    simple({ id: 'b_000005' }),
  ];
  const t = tallyReports(list, { range: { kind: 'gameDate', from: '2026-03-12', to: '2026-03-13' } });
  assert.equal(t.counted, 2);
  assert.equal(t.noDate, 1);
  assert.equal(t.outOfRange, 2);
  assert.deepEqual([t.firstDate, t.lastDate], ['2026-03-12', '2026-03-13']);
  assert.equal(tallyReports(list, { range: { kind: 'gameDate', from: null, to: '2026-03-12' } }).counted, 2, 'bos uc sinirsiz');
  assert.equal(tallyReports(list).firstDate, '2026-03-11');
});

test('silinmis taraf adi rapordan ve deleted: true; sifir satir listede yok; siralama order, silinmis, belirsiz', () => {
  const FX = { id: 'f_xxxxxx', name: 'Eski Ittifak' };
  const r = report({
    a: { factions: [FX], units: [{ itemId: 'i_xxxxx1', lines: [inf(5, { killed: 5 })] }] },
    b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [inf(0)] }] },
  });
  const r2 = report({
    id: 'b_bbbbbb',
    a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(1, { killed: 1 })] }] },
    b: { factions: [FC, FA], units: [{ itemId: 'i_zzzzz1', lines: [tank(1)] }] },
  });
  const t = tallyReports([r, r2], { factions: FACTIONS });
  assert.deepEqual(t.rows.map((x) => x.factionId), [FA.id, FX.id, UNKNOWN_FACTION], 'FB sifir, satir yok');
  const x = row(t, FX.id);
  assert.equal(x.name, 'Eski Ittifak');
  assert.equal(x.deleted, true);
  assert.equal(row(t, FA.id).deleted, false);
});

test('bozuk girdiler cokmeden 0 olur', () => {
  const bad = [null, 5, 'x', [], { applied: true }, { applied: true, sides: 'x', basis: 'y' },
    report({ a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [null, { category: 'yok', lost: 9 }, inf('x'), inf(-4), inf(NaN), { category: 'tank', lost: '3', damaged: 99 }] }] }, b: { factions: 'z', units: [] } })];
  bad[bad.length - 1].sides[1].units = null;
  bad[bad.length - 1].sides[0].units.unshift(null, { itemId: 5 });
  const t = tallyReports(bad, { factions: 'x', itemFactions: 7, range: 'x' });
  assert.equal(t.totals.personnel, 0);
  assert.equal(t.totals.vehicles, 0, 'damaged lost u gecemez');
  assert.equal(t.totals.damaged, 3);
  assert.doesNotThrow(() => tallyReports(undefined));
  assert.doesNotThrow(() => tallyReports(null, null));
  assert.doesNotThrow(() => tallyText(null));
});

test('50 rapor x 30 birim hizli (dongu hatasi yakalamak icin gevsek sinir)', () => {
  const list = [];
  for (let i = 0; i < 50; i++) {
    const units = Array.from({ length: 15 }, (_, k) => ({ itemId: `i_a${String(i).padStart(3, '0')}${String(k).padStart(3, '0')}`, lines: [inf(3, { killed: 1, wounded: 1, captured: 1 }), tank(1)] }));
    const unitsB = units.map((u) => ({ ...u, itemId: u.itemId.replace('i_a', 'i_b') }));
    list.push(report({ id: `b_${String(i).padStart(6, '0')}`, a: { factions: [FA], units }, b: { factions: [FB], units: unitsB } }));
  }
  const t0 = performance.now();
  const t = tallyReports(list, { factions: FACTIONS });
  assert.ok(performance.now() - t0 < 200);
  assert.equal(t.totals.personnel, 50 * 30 * 3);
});

// ---------------------------------------------------------------- tallyText

test('tallyText: iki dilli, TR paragraf bos satir EN paragraf; sayilar kendi dilinde; tarih araligi', () => {
  const big = report({
    gameDate: '2026-03-12',
    a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(1200, { killed: 400, wounded: 450, captured: 350 }), tank(6)] }] },
    b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [inf(64, { killed: 30, wounded: 22, captured: 12 }), tank(2)] }] },
    civilians: [{ itemId: 'i_bbbbb1', casualties: 18, by: 'A' }, { itemId: 'i_aaaaa1', casualties: 12, by: 'B' }],
  });
  const later = report({ id: 'b_bbbbbb', gameDate: '2026-03-15', a: { factions: [FA], units: [] }, b: { factions: [FB], units: [] } });
  const text = tallyText(tallyReports([big, later], { factions: FACTIONS }));
  assert.equal(text, [
    'Çatışma bilançosu (12/03/2026 - 15/03/2026, 2 çatışma)',
    'Lübnan Ordusu: 1.200 kayıp (400 ölü, 450 yaralı, 350 esir), 6 araç kaybı',
    'Kuzey Milisleri: 64 kayıp (30 ölü, 22 yaralı, 12 esir), 2 araç kaybı',
    'Tahmini sivil kayıp: 30 (ateşin yol açtığı: Lübnan Ordusu 18, Kuzey Milisleri 12)',
    '',
    'Casualty tally (12/03/2026 - 15/03/2026, 2 battles)',
    'Lübnan Ordusu: 1,200 casualties (400 killed, 450 wounded, 350 captured), 6 vehicles lost',
    'Kuzey Milisleri: 64 casualties (30 killed, 22 wounded, 12 captured), 2 vehicles lost',
    'Estimated civilian casualties: 30 (caused by fire from: Lübnan Ordusu 18, Kuzey Milisleri 12)',
  ].join('\n'));
  assert.ok(!/[—#]/.test(text), 'em dash ya da renk kodu yok');
  assert.ok(!text.includes('i_aaaaa1') && !text.includes('Piyade'), 'ikon kimligi ve birlik adi yok');
});

test('tallyText: tekil, tek tarih, tarihsiz baslik, eksik parcalar yazilmaz, turu ayrilmamis pay', () => {
  const one = report({ gameDate: '2026-03-12', a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(1, { captured: 1 }), tank(1)] }] }, b: { factions: [FB], units: [] } });
  const text = tallyText(tallyReports([one], { factions: FACTIONS }));
  assert.equal(text, 'Çatışma bilançosu (12/03/2026, 1 çatışma)\nLübnan Ordusu: 1 kayıp (1 esir), 1 araç kaybı\n\nCasualty tally (12/03/2026, 1 battle)\nLübnan Ordusu: 1 casualty (1 captured), 1 vehicle lost');
  const old = report({ typed: false, a: { factions: [FA], units: [{ itemId: 'i_aaaaa1', lines: [inf(5)] }] }, b: { factions: [FB], units: [{ itemId: 'i_bbbbb1', lines: [tank(2)] }] } });
  const t2 = tallyText(tallyReports([old], { factions: FACTIONS }));
  assert.match(t2, /^Çatışma bilançosu \(1 çatışma\)\nLübnan Ordusu: 5 kayıp \(5 türü ayrılmamış\)\nKuzey Milisleri: 2 araç kaybı\n\nCasualty tally \(1 battle\)/);
  assert.match(t2, /Lübnan Ordusu: 5 casualties \(5 not broken down\)\nKuzey Milisleri: 2 vehicles lost$/);
  const none = tallyText(tallyReports([]));
  assert.equal(none, 'Çatışma bilançosu (0 çatışma)\nBu aralıkta uygulanmış çatışma yok.\n\nCasualty tally (0 battles)\nNo applied battles in this range.');
});

test('tallyText: ortak, silinmis ve belirsiz adlar; taraf adlari ek almaz', () => {
  const multi = report({
    a: { factions: [FA, FC], units: [{ itemId: 'i_aaaaa1', lines: [inf(2, { killed: 2 })] }, { itemId: 'i_ccccc1', lines: [] }] },
    b: { factions: [{ id: 'f_dddddd', name: 'Eski' }], units: [{ itemId: 'i_ddddd1', lines: [inf(3, { killed: 3 })] }] },
    unitFactions: { i_aaaaa1: FA.id, i_ccccc1: FC.id },
    civilians: [{ itemId: 'i_ddddd1', casualties: 7, by: 'A' }],
  });
  const text = tallyText(tallyReports([multi], { factions: FACTIONS }));
  assert.match(text, /Eski \(silinmiş\): 3 kayıp \(3 ölü\)/);
  assert.match(text, /ateşin yol açtığı: Lübnan Ordusu ve Deniz Kuvveti \(ortak\) 7/);
  assert.match(text, /Eski \(deleted\): 3 casualties \(3 killed\)/);
  assert.match(text, /caused by fire from: Lübnan Ordusu and Deniz Kuvveti \(joint\) 7/);
  assert.ok(!/Ordusu'n|Ordusu’n/.test(text));
  const unk = report({ a: { factions: [FA, FC], units: [{ itemId: 'i_zzzzz1', lines: [inf(1, { killed: 1 })] }] }, b: { factions: [FB], units: [] } });
  const tu = tallyText(tallyReports([unk], { factions: FACTIONS }));
  assert.match(tu, /\(tarafı belirsiz\): 1 kayıp/);
  assert.match(tu, /\(no party\): 1 casualty/);
});

test('tallyText: sigmazsa her paragrafta "ve N taraf daha" / "and N more parties"; toplam sinir asilmaz', () => {
  const factions = Array.from({ length: 60 }, (_, i) => ({ id: `f_${String(i).padStart(6, '0')}`, name: `Uzun adli kurgusal taraf numara ${i}`, order: i }));
  const units = factions.map((f, i) => ({ itemId: `i_${String(i).padStart(6, '0')}`, lines: [inf(10 + i, { killed: 10 + i })] }));
  const r = report({ a: { factions: [], units }, b: { factions: [], units: [] }, unitFactions: Object.fromEntries(units.map((u, i) => [u.itemId, factions[i].id])) });
  const tally = tallyReports([r], { factions });
  assert.equal(tally.rows.length, 60);
  const text = tallyText(tally);
  assert.ok(Array.from(text).length <= BULLETIN_TEXT_MAX);
  const [tr, en] = text.split('\n\n');
  const m1 = /ve (\d+) taraf daha$/.exec(tr);
  const m2 = /and (\d+) more parties$/.exec(en);
  assert.ok(m1 && m2, 'iki paragrafta da kirpma notu');
  const shownTr = tr.split('\n').length - 2;
  assert.equal(shownTr + Number(m1[1]), 60, 'gosterilen + kalan = hepsi');
  assert.ok(!text.includes('…'), 'akilli kirpma yetti, emniyet kesmesi gerekmedi');
  // kucuk sinirda da cokmeden kisalir
  assert.ok(Array.from(tallyText(tally, { max: 300 })).length <= 300);
});
