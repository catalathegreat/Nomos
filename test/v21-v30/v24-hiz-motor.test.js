// Nomos: kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. v24 (25 Kasim): motor hizlandirmasinin kalici bekcisi.
// Hizlandirma sonucu hic degistirmez: sabit tohumlu senaryolarin raporu (JSON metni: anahtar ve dizi sirasi, kayan noktali
// sayilar dahil) hizlandirmadan onceki motorun (git b00ea1c) raporuyla ayni olmali. Ozetler test/fixtures/v24-hiz-motor.json'da;
// o motorla uretildi (komut: test/v24-hiz-senaryo.js basi). Test duserse: davranis bilerek degistiyse ozetler gerekcesiyle
// yeniden uretilir; degismediyse hizlandirma bir islem, toplama ya da rastgele sayi sirasini bozmustur.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { simulateBattle } from '../../shared/combat.js';
import { simulateBattle as v21Simulate } from '../fixtures/engine-2026-11-22/combat.js';
import { noCrew, noIntercept, intercepted } from '../yardimcilar/savas-esdeger.js';
import { HIZ_KATEGORILER, hizListe, hizOzet, hizSenaryo } from '../yardimcilar/v24-hiz-senaryo.js';

const { ozet } = JSON.parse(fs.readFileSync(new URL('../fixtures/v24-hiz-motor.json', import.meta.url), 'utf8'));
const LIST = hizListe();
const REPORTS = LIST.map(([, girdi]) => simulateBattle(girdi));

test('v24 hiz: sabit tohumlu senaryolarin raporu b00ea1c motoruyla birebir ayni', () => {
  assert.deepEqual(LIST.map(([ad]) => ad), Object.keys(ozet), 'ozet dosyasi senaryo listesiyle ayni');
  // SPEC-v40 3: ozetler roket ve fuze onlemesi olmayan motorundur. Denge tasiyan senaryo onleme kapali kosar; tasimayanda onlemenin
  // isledigi rapor sayilir ve cikar
  const missiles = LIST.filter(([, girdi], i) => intercepted(girdi, REPORTS[i])).length;
  const bad = LIST.filter(([ad, girdi], i) => !intercepted(girdi, REPORTS[i])
    && hizOzet(noCrew(girdi.balance ? simulateBattle(noIntercept(girdi)) : REPORTS[i])) !== ozet[ad]).map(([ad]) => ad);
  assert.deepEqual(bad, [], 'raporu degisen senaryolar');
  assert.ok(missiles <= LIST.length * 0.1, `roket ve fuze onleme ayiklamasi: ${missiles} / ${LIST.length}`);
});

test('v24 hiz: senaryolar motorun butun konularina ugrar (bekci bos kalmasin)', () => {
  const list = LIST.map(([, x]) => x);
  const units = (x) => (x.sides || []).flatMap((s) => (s && s.units) || []);
  const least = (n, f, label) => {
    const found = list.filter(f).length;
    assert.ok(found >= n, `${label}: ${found}`);
  };
  least(20, (x) => x.mode === 'strike' && x.approach === 'sead', 'radar avi');
  least(20, (x) => x.mode === 'strike' && x.approach === 'close', 'yakindan saldiri');
  least(20, (x) => x.mode !== 'strike' && units(x).some((u) => u.reserve), 'ihtiyat');
  least(20, (x) => units(x).some((u) => (u.lines || []).some((l) => l && l.embarked)), 'hava grubu');
  least(20, (x) => x.balance && x.balance.seaBlocks >= 0.5 && x.terrain, 'deniz kurali');
  const cats = new Set(list.flatMap((x) => (x.unitTypes || []).map((t) => t.category)));
  assert.ok(cats.size >= 26, `butun kategoriler: ${cats.size}`);
  const out = (n, f, label) => {
    const found = REPORTS.filter(f).length;
    assert.ok(found >= n, `${label}: ${found}`);
  };
  out(20, (r) => r.kamikaze, 'kamikaze');
  out(20, (r) => r.carrier, 'ucak gemisi');
  out(100, (r) => r.sides.some((s) => s.broken), 'kirilma');
  out(2, (r) => r.replay.rounds.some((x) => x.rest), 'kirpilan canlandirma');
});

test('v24 hiz: motor girdiyi degistirmez, pes pese kosular birbirine sizmaz', () => {
  for (let i = 0; i < 60; i++) {
    const input = hizSenaryo(i);
    const first = JSON.stringify(simulateBattle(input));
    assert.deepStrictEqual(input, hizSenaryo(i), `tohum ${i}: girdi ayni kaldi`);
    assert.equal(JSON.stringify(simulateBattle(input)), first, `tohum ${i}: ikinci kosu ayni`);
  }
});

// Sure bekcisi: kalabalik catismada (8'e 8 ikon x 60 satir, 26 kategori) motor v21 kopyasindan (22 Kasim, hizlandirmadan once)
// belirgin hizli kalmali. Mutlak sure degil oran, ikisi ayni surecte art arda ve en iyileri: makine yuku ikisini birlikte etkiler.
// Olculen oran 3,3-4,8 (40'a 40 ikonda ~10); sinir gurultu icin 1,5. Girdide hava grubu tanimi yok: iki motorun raporu da ayni
test('v24 hiz: kalabalik catismada motor v21 kopyasindan belirgin hizli, rapor ayni', () => {
  const keys = HIZ_KATEGORILER;
  const types = Array.from({ length: 60 }, (_, i) => ({ id: `t${i}`, name: `T${i}`, category: keys[i % keys.length], scores: {}, multiplier: 1, rangeKm: null, targets: null }));
  const side = (key, off) => ({
    key, posture: off ? 'defend' : 'attack', units: Array.from({ length: 8 }, (_, i) => ({
      itemId: key + i, title: key + i, factionId: key, lat: 33.9 + i * 0.001, lng: 35.5 + off + i * 0.001, lines: types.map((t, j) => ({ typeId: t.id, count: 1000000 + j * 1000 })),
    })),
  });
  const input = { sides: [side('A', 0), side('B', 0.05)], unitTypes: types, rounds: 2, seed: 5, conditions: { time: 'day', weather: 'clear' }, balance: {} };
  let was = Infinity;
  let now = Infinity;
  for (let i = 0; i < 3; i++) {
    const t0 = performance.now();
    const before = v21Simulate(input);
    const t1 = performance.now();
    const after = simulateBattle(input); // SPEC-v40 3: sure onleme acikken olculur, esitlik kapaliyken
    was = Math.min(was, t1 - t0);
    now = Math.min(now, performance.now() - t1);
    assert.ok(after.missiles.length > 0, 'onleme senaryoda isler');
    assert.equal(JSON.stringify(noCrew(simulateBattle(noIntercept(input)))), JSON.stringify(before));
  }
  assert.ok(was / now > 1.5, `v21 ${Math.round(was)} ms, simdi ${Math.round(now)} ms`);
});
