// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi), butun sayilar oyun verisidir. v49 kol K2, kusur 1: geri al yalniz
// adimin kendi alanlarina bakar (server/undo-fields.js). Ayni kaydin baska alanini degistiren masa geri almayi engellemez, yazdigi ezilmez.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { J, OPS, base, content, pt, world } from '../yardimcilar/v49-k2-ortak.js';
import { fieldMerge } from '../../server/undo-fields.js';
import { peopleOf } from '../../shared/prisoners.js';
import { unitTypesOf } from '../../shared/army.js';

const B = base();
const find = (w, coll, id) => w.s[coll].find((x) => x.id === id);
const same = (a, b) => { try { assert.deepEqual(a, b); return true; } catch { return false; } };

test('kusur: taraf adi degisir, oteki masa esir alir; adin geri alinmasi esirlere dokunmadan uygulanir, yinelemesi de', () => {
  for (const again of [false, true]) {
    const w = world(B);
    const [one, two] = w.desks;
    const { a, b, cut } = w.ids;
    one.act('faction:update', { id: a, patch: { name: 'Kuzey 2' } });
    two.act('unit:surrender', { id: cut, to: a });
    if (again) w.restart();
    const held = J(find(w, 'factions', a).held);
    assert.deepEqual([held[0].factionId, held[0].count], [b, 900]);
    const u = one.undo();
    assert.deepEqual([u.skippedCount, find(w, 'factions', a).name], [0, 'Kuzey']);
    assert.deepEqual(find(w, 'factions', a).held, held, 'oteki masanin esirleri yerinde');
    assert.equal(one.redo().skippedCount, 0);
    assert.deepEqual([find(w, 'factions', a).name, find(w, 'factions', a).held], ['Kuzey 2', held]);
    // ters sira: ad yerinde kalir, birlik geri gelir
    assert.equal(two.undo().skippedCount, 0);
    assert.deepEqual([find(w, 'factions', a).name, find(w, 'factions', a).held, peopleOf(find(w, 'items', cut), unitTypesOf(w.s))], ['Kuzey 2', undefined, 900]);
  }
});

// Gercekten ayni alana ya da ayni askere yazan, ya da gizlilik yuzunden reddedilen ciftler. Baska her cift geri alinabilir olmali
const CLASH = {
  item: ['yer<kaydir', 'kaydir<yer', 'kuvvet<bol', 'kuvvet<takviye', 'sira<katman', 'bol<kuvvet', 'takviye<kuvvet', 'takviye<bol', 'sonuc<kuvvet', 'sonuc<bol', 'sonuc<takviye'],
  faction: ['ad<taraf', 'taraf<ad', 'ad<lejant', 'taraf<lejant'], // lejant arada herkese acildi: eski ad delegeye ilk kez gorunurdu
  layer: ['ad<ac'], // katman arada herkese acildi
  gov: ['issiz<tarih', 'sonuc<takviye', 'gizle<kabine'], // gizliyken yazilan kabine geri almayla acilmaz
};
// Geri almanin sonucu "oteki masa tek basina yapsaydi" halinden hakli olarak ayrilan ciftler: ikinci islem birinciye bakarak hesaplandi
const BUILT_ON = new Set(['tarih', 'bol', 'takviye', 'sonuc', 'borc', 'lejant', 'sinir', 'sira', 'giris']);

test('her islem cifti: birinci masanin geri almasi ya bastan sona uygulanir ya da (listedeki ciftlerde) hic; oteki masanin isi kalir, yineleme bire bir doner', () => {
  let exact = 0;
  for (const [rec, ops] of Object.entries(OPS)) {
    const refused = [];
    for (const [n1, f1] of Object.entries(ops)) {
      for (const [n2, f2] of Object.entries(ops)) {
        if (n1 === n2) continue;
        const name = `${rec}: ${n1}<${n2}`;
        const w = world(B);
        const alone = world(B);
        alone.desks[1].act(...f2(alone.ids, alone.s));
        w.desks[0].act(...f1(w.ids, w.s));
        try { w.desks[1].act(...f2(w.ids, w.s)); } catch (e) { assert.ok(e.expose, e.stack); continue; }
        if ((n1.length + n2.length) % 2) w.restart();
        const was = content(w.s);
        const u = w.desks[0].undo();
        if (u.skippedCount) {
          refused.push(`${n1}<${n2}`);
          if (!u.applied) assert.deepEqual(content(w.s), was, `${name}: ret hicbir sey yazmaz`);
          continue;
        }
        if (!BUILT_ON.has(n2) && n1 !== 'tarih') { // tarih adimi yalniz kendi farkini duser (SPEC-v41)
          assert.deepEqual(content(w.s), content(alone.s), name); exact++; }
        assert.equal(w.desks[0].redo().skippedCount, 0, name);
        if (![n1, n2].includes('bol') || ![n1, n2].includes('sira')) assert.deepEqual(content(w.s), was, `${name}: yineleme`);
      }
    }
    assert.deepEqual(refused.sort(), (CLASH[rec] || []).slice().sort(), rec);
  }
  assert.ok(exact > 300, `${exact} cift bire bir karsilastirildi`);
});

test('gizlilik: alan alan geri alma kimseye yeni bir sey acmaz (iki yonde de)', () => {
  const cases = [
    // gizliyken degisen ad, oteki masa ikonu herkese acinca geri gelmez
    ['ad gizliyken', { visibility: { mode: 'admin' }, title: 'Gizli plan' }, { title: 'Depo' }, { visibility: { mode: 'public' } }],
    // ikonu gizleyen adim: gizliyken oteki masanin yazdigi ad geri almayla herkese acilmaz
    ['gizliyken yazilan ad', { visibility: { mode: 'public' } }, { visibility: { mode: 'admin' } }, { title: 'Gizli plan' }],
    // gizli guc listesi acildiysa eski sayi donmez
    ['guc', { visibility: { mode: 'public' }, forcesHidden: true }, { description: 'a' }, { forcesHidden: false }],
  ];
  for (const [name, first, one, two] of cases) {
    const w = world(B);
    const id = w.ids.own;
    w.desks[1].act('item:update', { id, patch: first });
    w.desks[0].act('item:update', { id, patch: one });
    w.desks[1].act('item:update', { id, patch: two });
    const was = content(w.s);
    const u = w.desks[0].undo();
    assert.deepEqual([u.dropped, u.skipped.map((x) => x.why)], [true, ['widened']], name);
    assert.deepEqual(content(w.s), was, name);
  }
  // daraltan yon ve delegenin okumadigi alan serbest
  const w = world(B);
  w.desks[0].act('item:update', { id: w.ids.own, patch: { title: 'Yeni' } });
  w.desks[1].act('item:update', { id: w.ids.own, patch: { visibility: { mode: 'admin' } } });
  assert.equal(w.desks[0].undo().skippedCount, 0);
  // gizli bolum
  const g = world(B);
  g.desks[0].act('gov:update', { id: 'TUR', patch: { cabinet: [{ name: 'Gizli Bakan', role: 'Savunma' }], secret: ['cabinet'] } });
  g.desks[0].act('gov:update', { id: 'TUR', patch: { cabinet: [{ name: 'Acik Bakan', role: 'Savunma' }] } });
  g.desks[1].act('gov:update', { id: 'TUR', patch: { secret: [] } });
  assert.deepEqual(g.desks[0].undo().skipped.map((x) => x.why), ['widened']);
  assert.equal(g.s.govs.TUR.cabinet[0].name, 'Acik Bakan');
});

test('kasa arada harcanip eski tutarina indiyse: elle yazilan hareketin geri almasi parayi duser, sunucu yeniden acilmis olsa da', () => {
  for (const again of [false, true]) {
    const w = world(B);
    const cash = () => w.s.govs.TUR.econ.budget;
    const c0 = cash();
    w.desks[1].act('gov:ledger', { id: 'TUR', amount: 1e6, note: 'once' });
    w.desks[0].act('gov:ledger', { id: 'TUR', amount: 4e8, note: 'gelen' });
    w.desks[1].act('gov:ledger', { id: 'TUR', amount: -4e8, note: 'harcanan' });
    if (again) w.restart();
    assert.equal(w.desks[0].undo().skippedCount, 0);
    assert.equal(cash(), c0 + 1e6 - 4e8);
    assert.deepEqual(w.s.govs.TUR.ledger.map((x) => x.note).filter(Boolean), ['once', 'harcanan']);
    // elle yazilan tutar oteki masanin karariydi: yerinde kalir
    const v = world(B);
    v.desks[0].act('gov:ledger', { id: 'TUR', amount: 4e8, note: 'gelen' });
    v.desks[1].act('gov:update', { id: 'TUR', set: { 'econ.budget': c0 } });
    if (again) v.restart();
    v.desks[0].undo();
    assert.equal(v.s.govs.TUR.econ.budget, c0);
  }
});

test('fieldMerge: ayni bolme arada degistiyse hicbir sey yazmaz; ad, iki dili ve delegeye giden hali tek bolmedir; kayittaki nesneler degismez', () => {
  const f = { id: 'f_1', name: 'A', color: '#111111', description: '' };
  const out = fieldMerge('factions', { ...f, name: 'B', held: [{ factionId: 'f_2', count: 5 }] }, { ...f, name: 'B' }, f);
  assert.deepEqual(out, { ...f, held: [{ factionId: 'f_2', count: 5 }] });
  assert.equal(fieldMerge('factions', { ...f, name: 'C' }, { ...f, name: 'B' }, f), null);
  const i = { id: 'i_1', type: 'marker', title: 'A', titleEn: '', icon: { size: 36, color: '#111111', color2: '' }, forces: [{ typeId: 'u', count: 5 }] };
  assert.equal(fieldMerge('items', { ...i, title: 'B', titleEn: 'C' }, { ...i, title: 'B' }, i), null);
  assert.equal(fieldMerge('items', { ...i, forces: [{ typeId: 'u', count: 9 }], repairs: [{ typeId: 'u', count: 1 }] }, { ...i, forces: [{ typeId: 'u', count: 9 }] }, i), null, 'ayni askerler');
  const now = { ...i, icon: { size: 60, color: '#222222', color2: '' } };
  assert.deepEqual(fieldMerge('items', now, { ...i, icon: { ...i.icon, color: '#222222' } }, i).icon, { size: 60, color: '#111111', color2: '' });
  assert.deepEqual(now.icon.color, '#222222');
  assert.equal(fieldMerge('items', { ...i, icon: { ...i.icon, color: '#222222', color2: '#333333' } }, { ...i, icon: { ...i.icon, color: '#222222' } }, i), null);
  // ulke karti yaprak yaprak; para birimi arada degistiyse eski tutar yazilmaz
  const g = { id: 'TUR', currency: 'TRY', econ: { gdp: 5, inflation: 2 }, notes: 'x' };
  assert.deepEqual(fieldMerge('govs', { ...g, econ: { gdp: 9, inflation: 7 } }, { ...g, econ: { gdp: 5, inflation: 7 } }, g).econ, { gdp: 9, inflation: 2 });
  assert.equal(fieldMerge('govs', { ...g, currency: 'USD', econ: { gdp: 5, inflation: 7 } }, { ...g, econ: { gdp: 5, inflation: 7 } }, g), null);
  assert.equal(fieldMerge('battles', i, i, i), null, 'rapor butun kalir');
});

// Iki masa, karisik sira. Her geri almada: adimin dokunmadigi alan degismez; kisi sayisi ve ulkelerin kasasi tam adimin oynattigi kadar geri gider
const SEEDS = Number(process.env.TOHUM) || 12;
test(`rastgele: iki masa, ${SEEDS} tohum; geri al hicbir zaman oteki masanin alanini ezmez, asker ve para cogalmaz`, () => {
  const count = { undo: 0, redo: 0, refused: 0, partial: 0 };
  for (let seed = 1; seed <= SEEDS; seed++) {
    let x = seed * 7919;
    const r = (n) => { x = (x * 1103515245 + 12345) % 2147483648; return Math.floor((x / 2147483648) * n); };
    const w = world(B);
    const i = w.ids;
    const people = () => w.s.items.reduce((n, it) => n + peopleOf(it, unitTypesOf(w.s)), 0) + w.s.factions.reduce((n, f) => n + (f.held || []).reduce((m, h) => m + h.count, 0), 0);
    const cash = () => ['TUR', 'SYR'].map((id) => w.s.govs[id].econ.budget);
    const unit = () => { const l = w.s.items.filter((it) => it.forces); return l[r(l.length)] || w.s.items[0]; };
    const fac = () => [i.a, i.b, i.d][r(3)];
    const land = () => ['TUR', 'SYR'][r(2)];
    const ops = [
      () => ['item:update', { id: unit().id, patch: [{ title: `Ad ${r(99)}` }, { description: `n${r(99)}` }, { status: ['damaged', 'active', 'planned'][r(3)] }, { icon: { size: 20 + r(60) } },
        { fort: ['', 'trench'][r(2)] }, { geometry: pt(35 + r(20) / 10, 39) }, { forces: [{ typeId: i.type, count: 100 + r(9000) }] }, { layerId: [i.l1, i.l2][r(2)] }][r(8)] }],
      () => ['items:move', { ids: [unit().id], dLng: 0.1, dLat: 0 }],
      () => ['items:bulkUpdate', { ids: w.s.items.filter((it) => it.forces).map((it) => it.id), patch: { status: ['damaged', 'active'][r(2)] } }],
      () => ['faction:update', { id: fac(), patch: [{ name: `Taraf ${r(99)}` }, { color: ['#14b8a6', '#facc15'][r(2)] }, { description: `t${r(99)}` }][r(3)] }],
      () => ['faction:prisoners', { id: i.a, factionId: [i.b, i.d][r(2)], count: r(900) }],
      () => ['unit:surrender', { id: i.cut, to: [i.a, i.d][r(2)] }],
      () => ['battle:apply', { id: i.rep }],
      () => ['gov:update', { id: land(), ...[{ patch: { notes: `g${r(99)}` } }, { set: { 'econ.inflation': r(30) } }, { set: { 'econ.tariff': r(20) } }, { set: { 'health.doctors': 1 + r(9) } }][r(4)] }],
      () => ['gov:ledger', { id: land(), amount: (1 + r(900)) * 1e6, note: `k${r(99)}` }],
      () => ['gov:pay', { from: land(), to: land(), amount: (1 + r(90)) * 1e6, cur: 'USD', mode: 'grant' }],
      () => ['gov:loan', { id: land(), action: 'take', loan: { cur: 'USD', amount: (1 + r(9)) * 1e6, rate: 4, from: 'Banka' } }],
      () => ['unit:reinforce', { ids: [unit().id], size: 'p25' }],
      () => ['party:update', { factionId: fac(), patch: { name: `Parti ${r(99)}`, color: '#8b5cf6' } }],
      () => ['session:update', { patch: { settings: { gameDate: `2026-0${6 + r(3)}-10` } } }],
      () => ['layer:update', { id: [i.l1, i.l2][r(2)], patch: [{ name: `K${r(99)}` }, { locked: false }][r(2)] }],
    ];
    const moved = new Map(); // adim -> { kisi, kasa }: adimin ileri yondeki payi
    for (let n = 0; n < 70; n++) {
      const d = w.desks[r(2)];
      const k = r(10);
      const [p0, c0] = [people(), cash()];
      if (k < 6) {
        const steps = new Set(w.history.steps(w.s));
        try { d.act(...ops[r(ops.length)]()); } catch (e) { assert.ok(e.expose, e.stack); continue; }
        for (const st of w.history.steps(w.s)) if (!steps.has(st)) moved.set(st, { people: people() - p0, cash: cash().map((v, j) => v - c0[j]) });
        continue;
      }
      const undo = k < 9;
      const was = J(w.s);
      const before = new Map(w.history.steps(w.s).map((st) => [st, { t: st.t, ents: J(st.ents) }]));
      const res = undo ? d.undo() : d.redo();
      if (res.empty) continue;
      const name = `tohum ${seed}, adim ${n}: ${undo ? 'geri' : 'ileri'} ${res.step.action}`;
      if (!res.applied) { count.refused++; assert.deepEqual(content(w.s), content(was), name); continue; }
      const step = w.history.steps(w.s).find((st) => before.has(st) && st.t !== before.get(st).t) || null; // uygulanan adimin damgasi yenilenir
      assert.ok(step, name);
      count[undo ? 'undo' : 'redo']++;
      if (res.skippedCount) { count.partial++; moved.delete(step); }
      // hangi alanlar degisti: yalniz adimin alanlari (ulkede tarafin izledigi delegasyon ve ordu tabani da)
      const touched = new Map();
      for (const e of before.get(step).ents) {
        const key = `${e.coll} ${e.id}`;
        if (!touched.has(key)) touched.set(key, new Set());
        for (const q of new Set([...Object.keys(e.before || {}), ...Object.keys(e.after || {})])) if (!e.before || !e.after || !same(e.before[q], e.after[q])) touched.get(key).add(q);
      }
      for (const coll of ['items', 'factions', 'layers', 'unitTypes']) {
        for (const old of was[coll]) {
          const now = w.s[coll].find((q) => q.id === old.id);
          if (!now) continue;
          for (const q of Object.keys(old)) if (q !== 'updatedAt' && !same(old[q], J(now)[q])) assert.ok((touched.get(`${coll} ${old.id}`) || new Set()).has(q), `${name}: ${coll}.${q}`);
        }
      }
      const share = moved.get(step);
      if (share && !res.skippedCount) {
        const sign = undo ? -1 : 1;
        assert.equal(people() - p0 - sign * share.people, 0, `${name}: kisi`);
        cash().forEach((v, j) => assert.ok(Math.abs(v - c0[j] - sign * share.cash[j]) < 1, `${name}: kasa ${j} ${v - c0[j]} beklenen ${sign * share.cash[j]}`));
      }
      if (n % 17 === 16) { w.restart(); moved.clear(); }
    }
  }
  assert.ok(count.undo > SEEDS * 8 && count.redo > SEEDS, JSON.stringify(count));
  console.log(`[v49 k2] ${JSON.stringify(count)}`);
});
