// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v27 1: kayit sahibi olmayan bolmede satir sirasi.
// Sayilar oyun puanidir. Her keep kipi, keepHq, byType, her into, tek seferde ve parca parca birlestirmede forces, repairs,
// recovering ve her geminin embarked dizisi ozgun sirayla, bayt bayt ayni doner; tam geri birlestirmeden sonra artik kayit yok.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePlan, mergedState } from '../../shared/units-merge.js';
import { splitItem, unitStamp } from '../../shared/units-split.js';
import { normalizeItem } from '../../shared/schema.js';
import { splitOrder as splitOrderV26, mergeOrder as mergeOrderV26, joinOrders as joinOrdersV26 } from '../fixtures/sira-taban-2a8b957/row-order.js';
import { mergePlan as mergePlanV26, mergedState as mergedStateV26 } from '../fixtures/sira-taban-2a8b957/units-merge.js';
import { splitItem as splitItemV26 } from '../fixtures/sira-taban-2a8b957/units-split.js';
import { fitRecord, graphOf, joinOrders, mergeOrder, splitOrder } from '../../shared/row-order.js';

const TYPES = [
  { id: 'unt_aaaaaa', name: 'Piyade', category: 'infantry' }, { id: 'unt_bbbbbb', name: 'Tank', category: 'tank' },
  { id: 'unt_cccccc', name: 'Topcu', category: 'artillery' }, { id: 'unt_hhhhhh', name: 'Karargah', category: 'hq' },
  { id: 'unt_gggggg', name: 'Gemi', category: 'carrier', airWingMax: 40 }, { id: 'unt_jjjjjj', name: 'Jet', category: 'fighter' },
  { id: 'unt_kkkkkk', name: 'Heli', category: 'helicopter' }, { id: 'unt_dddddd', name: 'Hava savunma', category: 'infantry' },
  { id: 'unt_eeeeee', name: 'Ikmal', category: 'infantry' }, { id: 'unt_iiiiii', name: 'Ikinci karargah', category: 'hq' },
  { id: 'unt_llllll', name: 'Ikinci gemi', category: 'carrier', airWingMax: 30 }, { id: 'unt_mmmmmm', name: 'Insansiz', category: 'fighter' },
];
const [A, B, CC, HQ, SHIP, JET, HELI, D, E, HQ2, SHIP2, UAV] = TYPES.map((x) => x.id);
const state = (items) => ({
  items, unitTypes: TYPES, layers: [{ id: 'l_aaaaaa', visibility: { mode: 'admin' }, locked: false }],
  profiles: [{ id: 'p_adm001', role: 'admin', groupIds: [] }], groups: [], factions: [{ id: 'f_aaaaaa', parties: { profiles: [], groups: [] } }],
});
const unit = (id, extra = {}) => normalizeItem({
  id, type: 'marker', layerId: 'l_aaaaaa', title: id, factionId: 'f_aaaaaa', geometry: { type: 'Point', coordinates: [35.5, 33.89] }, createdAt: 1000,
  forces: [{ typeId: A, count: 100 }], ...extra,
});
const ARRAYS = ['forces', 'repairs', 'recovering'];
const rowsOf = (it) => JSON.stringify(ARRAYS.map((k) => (it[k] === undefined ? null : it[k])));
const canon = (v) => (Array.isArray(v) ? v.map(canon)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : v);
const plainOf = (it, skip = []) => { const y = { ...it }; for (const k of ['updatedAt', ...skip]) delete y[k]; return JSON.stringify(canon(y)); };

// Bolme sonucunu kimlikli alicilara cevirir: [ana ikon (varsa), ...parcalar]
function receivers(r) {
  const parts = r.parts.map((p, i) => (p.id ? p : { ...p, id: `i_parca${String(i).padStart(3, '0')}` }));
  return r.main.id === parts[0].id ? parts : [r.main, ...parts];
}

// Sayi korunumu: (dizi, anahtar) basina toplam; gemide (gemi turu, ucak turu)
function tally(items) {
  const m = new Map();
  const add = (k, n) => m.set(k, (m.get(k) || 0) + n);
  for (const it of items) {
    for (const x of it.forces || []) {
      add(`f:${x.typeId}`, x.count);
      for (const e of x.embarked || []) add(`e:${x.typeId}:${e.typeId}`, e.count);
    }
    for (const k of ['repairs', 'recovering']) for (const x of it[k] || []) add(`${k}:${x.typeId}|${x.readyOn || ''}`, x.count);
  }
  return JSON.stringify([...m].filter(([, n]) => n > 0).sort((a, b) => (a[0] < b[0] ? -1 : 1)));
}

function rng(seed) {
  let s = seed >>> 0;
  return (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
}
const shuffle = (rnd, a) => { const out = [...a]; for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; } return out; };
const DATES = ['2026-02-03', '2026-03-01', '2026-01-15'];

// ---------------------------------------------------------------- yeniden uretim (SPEC-v26 3.9'un saydigi siniflar)

test('1.1: kayit sahibi olmayan bolme; kucuk sayi, 0 satir, ture gore, parca parca: her into ozgun sira, artik kayit yok', () => {
  const cases = [
    // "A 1, B 1" iki esit parca (first): parcalar [A] ve [B]
    { name: 'first kucuk', src: { forces: [{ typeId: A, count: 1 }, { typeId: B, count: 1 }] }, plan: { rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: 'first' } },
    // 0 sayili satir ana ikonda, into baska parca
    { name: 'unit 0 satir', src: { forces: [{ typeId: CC, count: 0 }, { typeId: A, count: 30 }, { typeId: B, count: 2 }] }, plan: { rows: [{ count: 2, mode: 'number', value: 10 }], rest: 'main', keep: 'unit' } },
    // Her turu ayri birlik yap + ilk parca
    { name: 'first byType', src: { forces: [{ typeId: B, count: 3 }, { typeId: A, count: 200 }, { typeId: CC, count: 0 }, { typeId: D, count: 7 }], repairs: [{ typeId: D, count: 2 }, { typeId: A, count: 4 }] }, plan: { byType: true, keep: 'first' } },
    // hava grubu: kucuk sayili ucak turleri ayri parcalara duser
    { name: 'unit hava grubu', src: { forces: [{ typeId: SHIP, count: 3, embarked: [{ typeId: HELI, count: 1 }, { typeId: JET, count: 1 }, { typeId: UAV, count: 0 }] }, { typeId: A, count: 3 }] }, plan: { rows: [{ count: 2, mode: 'number', value: 1 }], rest: 'main', keep: 'unit' } },
  ];
  for (const c of cases) {
    const src = unit('i_kaynak1', c.src);
    const r = splitItem(src, { spreadKm: 1, ...c.plan }, TYPES);
    assert.equal(r.error, undefined, c.name);
    const all = receivers(r);
    for (const into of all.map((x) => x.id)) {
      const back = mergePlan(state(all), all.map((x) => x.id), into, {});
      assert.equal(back.error, undefined, `${c.name} ${into}`);
      assert.equal(rowsOf(back.item), rowsOf(src), `${c.name} into ${into}`);
      assert.equal('rowOrder' in back.item, false, `${c.name} into ${into}: artik kayit`);
      if (into === src.id && c.plan.keep === 'unit') assert.equal(plainOf(back.item), plainOf(src), `${c.name}: oge bolmeden onceki hali`);
    }
  }
});

test('1.1: unit ve first, kaynak komutanlik: kayit sahibi bir parcaya yutulsa da kalan parcalar ozgun sirayla birlesir', () => {
  const src = unit('i_kaynak1', { forces: [{ typeId: HQ, count: 1 }, { typeId: B, count: 2 }, { typeId: A, count: 900 }, { typeId: CC, count: 0 }], command: { level: 'corps' } });
  for (const keep of ['unit', 'first']) {
    const r = splitItem(src, { rows: [{ count: 3, mode: 'number', value: 1 }], rest: keep === 'first' ? 'last' : 'main', keep, spreadKm: 1 }, TYPES);
    assert.equal(r.error, undefined, keep);
    const all = receivers(r);
    // once kayit sahibi bir parcaya yutulur, sonra kalanlar
    let st = state(all);
    const one = mergePlan(st, [all[0].id, all[1].id], all[1].id, {});
    st = mergedState(st, one);
    const rest = st.items.map((x) => x.id);
    for (const into of rest) {
      const back = mergePlan(st, rest, into, {});
      assert.equal(rowsOf(back.item), rowsOf(src), `${keep} into ${into}`);
      assert.equal('rowOrder' in back.item, false, `${keep}: artik kayit`);
    }
  }
});

// ---------------------------------------------------------------- rastgele denetleyici

// Rastgele kaynak: karisik sira, 0 satirlar, kucuk ya da gercekci sayilar, karargah, gemi ve hava grubu (0 satirlariyla), onarim, iyilesen
function randomSource(rnd, big, extra = {}) {
  const forces = [];
  for (const id of shuffle(rnd, [A, B, CC, HQ, D, E, HQ2, SHIP, SHIP2])) {
    if (!rnd(3)) continue;
    const count = !rnd(big ? 14 : 6) ? 0 : big ? 40 + rnd(60000) : 1 + rnd(4) + (rnd(3) ? 0 : rnd(40));
    const row = { typeId: id, count };
    if ((id === SHIP || id === SHIP2) && count > 0 && rnd(4)) {
      row.embarked = shuffle(rnd, [JET, HELI, UAV]).filter(() => rnd(3)).map((typeId) => ({ typeId, count: rnd(4) ? rnd(count * 8 + 1) : 0 }));
    }
    forces.push(row);
  }
  if (!forces.some((x) => x.count > 0)) forces.push({ typeId: A, count: 1 + rnd(big ? 5000 : 5) });
  const dated = () => shuffle(rnd, [A, B, CC, HQ, D, SHIP]).filter(() => !rnd(3))
    .flatMap((typeId) => (rnd(2) ? [{ typeId, count: 1 + rnd(big ? 300 : 4) }] : []).concat(rnd(2) ? [{ typeId, count: 1 + rnd(9), readyOn: DATES[rnd(3)] }] : []));
  return unit('i_kaynak1', { forces, repairs: shuffle(rnd, dated()), recovering: shuffle(rnd, dated()), ...extra });
}

function randomPlan(rnd, keep) {
  const byType = keep !== 'unit' && !rnd(4);
  if (byType) return { byType: true, keep, keepHq: keep === 'command' && !!rnd(2), command: { level: 'army' }, spreadKm: 1 };
  const rows = [];
  const n = 1 + rnd(3);
  for (let i = 0; i < n; i++) {
    const mode = keep === 'unit' ? ['number', 'number', 'percent'][rnd(3)] : ['equal', 'number', 'percent'][rnd(3)];
    rows.push({ count: 1 + rnd(5), mode, ...(mode === 'number' ? { value: 1 + rnd(rnd(2) ? 4 : 400) } : mode === 'percent' ? { value: 5 + rnd(20) } : {}) });
  }
  return { rows, rest: keep === 'unit' ? 'main' : ['main', 'last', 'extra'][rnd(3)], keep, keepHq: keep === 'command' && !!rnd(2), command: { level: 'army' }, spreadKm: 1 };
}

// Birlesmeyi parti parti yapar (rastgele alt kumeler, rastgele into, her parti once sayi korunumu); son parti kalanlarin hepsi
function mergeBack(rnd, all, batches, dissolve) {
  let st = state(all);
  let left = all.map((x) => x.id);
  const want = tally(all);
  for (let b = 1; b < batches && left.length > 2; b++) {
    const pick = shuffle(rnd, left).slice(0, 2 + rnd(left.length - 2));
    const plan = mergePlan(st, pick, pick[rnd(pick.length)], { dissolve });
    if (plan.error) return { error: plan.error };
    st = mergedState(st, plan);
    if (tally(st.items) !== want) return { lost: true };
    left = left.filter((id) => !plan.gone.includes(id));
  }
  const into = left[rnd(left.length)];
  const plan = mergePlan(st, left, into, { dissolve });
  if (plan.error) return { error: plan.error };
  return { item: plan.item, into, lost: tally([plan.item]) !== want };
}

const KEEPS = ['command', 'unit', 'first'];

// Bir kusak bolme ve kismi birlestirme: kaynagin kendisi onceki bir bolmenin kayitli parcasi olur (ikinci kusak)
function secondGeneration(rnd, src) {
  const r = splitItem(src, { rows: [{ count: 2 + rnd(3), mode: 'number', value: 1 + rnd(3) }], rest: 'main', keep: 'unit', spreadKm: 1 }, TYPES);
  if (r.error) return null;
  const all = receivers(r);
  const pick = shuffle(rnd, all.map((x) => x.id)).slice(0, 2);
  const plan = mergePlan(state(all), pick, pick[0], {});
  return plan.error ? null : { ...plan.item, id: 'i_kaynak1' };
}

function fuzz(seed, runs, big) {
  const rnd = rng(seed);
  const seen = { splits: 0, merges: 0, command: 0, unit: 0, first: 0, keepHq: 0, byType: 0, batches: 0, holderless: 0, cmdSource: 0, legacy: 0, second: 0, recorded: 0, wing: 0, zero: 0 };
  const bad = { order: [], lost: 0, residual: [], item: [], by: {} };
  for (let k = 0; k < runs; k++) {
    const keep = KEEPS[k % 3];
    const withCommand = keep !== 'command' && !rnd(3);
    const legacy = withCommand && !rnd(3);
    let src = randomSource(rnd, big, withCommand ? { command: { level: 'corps' } } : {});
    if (legacy) {
      // v26 ile yazilmis kayit: kaynagin kendi sirasi (komutanligin command.order'i)
      const keys = (rows) => (rows || []).map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId));
      src = unit('i_kaynak1', { ...src, command: { level: 'corps', order: { forces: keys(src.forces), repairs: keys(src.repairs) } } });
    }
    const second = !withCommand && !rnd(6) ? secondGeneration(rnd, src) : null;
    if (second) src = second;
    const plan = randomPlan(rnd, keep);
    const r = splitItem(src, plan, TYPES);
    if (r.error) continue;
    const all = receivers(r);
    if (all.length < 2) continue;
    seen.splits++;
    if (tally(all) !== tally([src])) { bad.lost++; continue; }
    const batches = 1 + rnd(4);
    const back = mergeBack(rnd, all, batches, keep === 'command' && !src.command);
    if (back.error) continue;
    seen.merges++;
    seen[keep]++;
    if (plan.keepHq) seen.keepHq++;
    if (plan.byType) seen.byType++;
    if (batches > 1) seen.batches++;
    if (keep !== 'command' && !src.command) seen.holderless++;
    if (withCommand) seen.cmdSource++;
    if (legacy) seen.legacy++;
    if (second) seen.second++;
    if (all.some((x) => x.rowOrder)) seen.recorded++;
    if ((src.forces || []).some((x) => x.embarked && x.embarked.length > 1)) seen.wing++;
    if ((src.forces || []).some((x) => x.count === 0)) seen.zero++;
    if (back.lost) bad.lost++;
    const cls = `${keep}${plan.byType ? '+tur' : ''}${keep !== 'command' && !src.command ? ' sahipsiz' : ''} ${batches > 1 ? 'parca' : 'tek'}`;
    bad.by[cls] = bad.by[cls] || [0, 0];
    bad.by[cls][1]++;
    if (rowsOf(back.item) !== rowsOf(src)) bad.by[cls][0]++;
    if (rowsOf(back.item) !== rowsOf(src)) bad.order.push(`#${k} ${keep}${plan.byType ? ' byType' : ''}${plan.keepHq ? ' hq' : ''} parti ${batches} into ${back.into}\n  ${rowsOf(src)}\n  ${rowsOf(back.item)}`);
    // artik kayit: kaynakta kayit yoksa sonucta da yok; varsa (ikinci kusak) kaynaginkiyle bayt bayt ayni
    const wantOrder = second ? JSON.stringify(src.rowOrder) : undefined;
    if (!legacy && JSON.stringify(back.item.rowOrder) !== wantOrder) bad.residual.push(`#${k} ${keep} ${JSON.stringify(back.item.rowOrder)} / ${wantOrder}`);
    if (back.item.command && back.item.command.order) bad.residual.push(`#${k} ${keep} command.order kaldi`);
    if (keep === 'unit' && !legacy && back.into === src.id && plainOf(back.item) !== plainOf(src)) bad.item.push(`#${k} ${plainOf(src)}\n  ${plainOf(back.item)}`);
  }
  return { seen, bad };
}

for (const [seed, runs, big] of [[27, 24000, false], [72, 12000, true]]) {
  test(`1.2: rastgele (tohum ${seed}, ${big ? 'gercekci' : 'kucuk'} sayilar): bozuk sira 0, sayi korunumu hatasi 0, artik kayit 0`, (t) => {
    const { seen, bad } = fuzz(seed, runs, big);
    t.diagnostic(`${JSON.stringify(seen)} bozuk ${bad.order.length} kayip ${bad.lost} artik ${bad.residual.length} oge ${bad.item.length}`);
    t.diagnostic(`sinif (bozuk / toplam) ${Object.entries(bad.by).sort().map(([k, [x, n]]) => `${k} ${x}/${n}`).join(', ')}`);
    assert.equal(bad.order.length, 0, `${bad.order.length} / ${seen.merges}\n${bad.order.slice(0, 3).join('\n')}`);
    assert.equal(bad.lost, 0, 'sayi korunumu');
    assert.equal(bad.residual.length, 0, bad.residual.slice(0, 3).join('\n'));
    assert.equal(bad.item.length, 0, bad.item.slice(0, 2).join('\n'));
    for (const k of KEEPS) assert.ok(seen[k] > seen.merges / 6, `${k} ${seen[k]}`);
    assert.ok(seen.byType > runs / 20 && seen.keepHq > runs / 20 && seen.batches > runs / 3 && seen.holderless > runs / 5 && seen.cmdSource > runs / 20
      && seen.legacy > runs / 80 && seen.second > runs / 80 && seen.wing > runs / 20 && seen.zero > runs / 10, JSON.stringify(seen));
  });
}

// ---------------------------------------------------------------- kayit ne zaman yazilir, ne zaman duser

test('1.3: kayit yalniz bilgi kaybeden aliciya; tek tur ya da her parcada butun satirlar varsa yazilmaz; istekteki kayit okunmaz', () => {
  const plan = (extra = {}) => ({ rows: [{ count: 2, mode: 'number', value: 1 }], rest: 'main', keep: 'unit', spreadKm: 1, ...extra });
  const one = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 1000 }] }), plan(), TYPES);
  for (const it of [one.main, ...one.parts]) assert.equal('rowOrder' in it, false, 'tek tur');
  const full = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: B, count: 800 }] }), plan({ rows: [{ count: 3, mode: 'number', value: 100 }] }), TYPES);
  for (const it of [full.main, ...full.parts]) assert.equal('rowOrder' in it, false, 'her parca [A, B]');
  // [A 3, B 1] iki parca 1'er: parcalar [A] ve [A] ya da [B]; ana ikon [A, B] tam
  const small = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 3 }, { typeId: B, count: 1 }] }), plan(), TYPES);
  assert.equal('rowOrder' in small.main, false, 'ana ikon butun satirlari tasir');
  for (const p of small.parts) assert.deepEqual(p.rowOrder, { forces: [A, B] });
  const forged = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 3 }, { typeId: B, count: 1 }] }), { ...plan(), rowOrder: { forces: [B, A] } }, TYPES);
  for (const p of forged.parts) assert.deepEqual(p.rowOrder, { forces: [A, B] }, 'istekteki kayit okunmaz');
  // onarim ve hava grubu
  // ture gore (first): onarim satiri kendi turunun parcasina gider
  const rep = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 4 }, { typeId: B, count: 4 }], repairs: [{ typeId: B, count: 1 }, { typeId: A, count: 1, readyOn: '2026-02-03' }] }), { byType: true, keep: 'first', spreadKm: 1 }, TYPES);
  assert.deepEqual(rep.parts.map((x) => x.rowOrder), [0, 1].map(() => ({ forces: [A, B], repairs: [B, `${A}|2026-02-03`] })));
  const wing = splitItem(unit('i_kaynak1', { forces: [{ typeId: SHIP, count: 3, embarked: [{ typeId: HELI, count: 1 }, { typeId: JET, count: 1 }] }] }), plan(), TYPES);
  assert.ok([wing.main, ...wing.parts].some((x) => JSON.stringify(x.rowOrder) === JSON.stringify({ embarked: { [SHIP]: [HELI, JET] } })));
  // komutanlik: birinci kat v26 kosuluyla command.order'a (SPEC-v27 1.4 a), ikinci kat bilgi kaybeden aliciya; istekteki command.order okunmaz
  const cmd = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: HQ, count: 1 }] }), { rows: [{ count: 4, mode: 'equal' }], rest: 'main', keep: 'command', keepHq: true, command: { level: 'army', order: { forces: [HQ, A] } }, spreadKm: 1 }, TYPES);
  assert.deepEqual(cmd.main.command, { level: 'army', order: { forces: [A, HQ] } });
  assert.deepEqual(cmd.main.rowOrder, { forces: [A, HQ] }, 'ana ikon [karargah] da bilgi kaybeder');
  for (const p of cmd.parts) assert.deepEqual(p.rowOrder, { forces: [A, HQ] });
  // satiri olmayan alici kayit almaz (bos komutanlik); kimlik tasiyan alici yalniz kaynagin eski kaydini devralir
  const empty = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 1 }, { typeId: B, count: 1 }] }), { rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 1 }, TYPES);
  assert.equal('rowOrder' in empty.main, false);
  assert.deepEqual(empty.parts.map((p) => p.rowOrder), [{ forces: [A, B] }, { forces: [A, B] }]);
  const heir = splitItem(unit('i_kaynak1', { forces: [{ typeId: B, count: 1 }, { typeId: CC, count: 1 }], rowOrder: { forces: [A, B, CC] } }), { rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 1 }, TYPES);
  assert.deepEqual([heir.main.rowOrder, ...heir.parts.map((p) => p.rowOrder)], [0, 1, 2].map(() => ({ forces: [A, B, CC] })), 'eski kayit ana ikonda kalir');
  // eski kayit kaynagin sirasiyla celisirse (satirlar sonradan yeniden dizildi) kaynagin sirasi once gelir
  const moved = unit('i_kaynak1', { forces: [{ typeId: B, count: 1 }, { typeId: A, count: 1 }], rowOrder: { forces: [A, B, CC] } });
  const mr = splitItem(moved, { rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: 'first', spreadKm: 1 }, TYPES);
  const mall = receivers(mr);
  for (const into of mall.map((x) => x.id)) assert.equal(rowsOf(mergePlan(state(mall), mall.map((x) => x.id), into, {}).item), rowsOf(moved), `celisen eski kayit, into ${into}`);
  // bolme damgasi kaydi icerir (onizleme bayatsa sunucu reddeder); alan yoksa damga degismez
  const plainUnit = unit('i_damga01', { forces: [{ typeId: A, count: 1 }, { typeId: B, count: 1 }] });
  assert.notEqual(unitStamp(plainUnit), unitStamp({ ...plainUnit, rowOrder: { forces: [B, A] } }));
  assert.equal(unitStamp(plainUnit), unitStamp({ ...plainUnit, rowOrder: undefined }));
});

test('1.3: kismi birlestirmede kayit kalir, tam geri birlestirmede duser; v26 command.order v26 kuraliyla kalir ya da duser, bilgisi rowOrder kaydinda kalir', () => {
  const src = unit('i_kaynak1', { forces: [{ typeId: B, count: 1 }, { typeId: A, count: 1 }, { typeId: CC, count: 1 }] });
  const r = splitItem(src, { rows: [{ count: 3, mode: 'equal' }], rest: 'main', keep: 'first', spreadKm: 1 }, TYPES);
  const all = receivers(r);
  assert.deepEqual(all.map((x) => x.rowOrder), [0, 1, 2].map(() => ({ forces: [B, A, CC] })));
  const half = mergePlan(state(all), [all[2].id, all[0].id], all[2].id, {});
  assert.deepEqual(half.item.forces.map((x) => x.typeId), [B, CC]);
  assert.deepEqual(half.item.rowOrder, { forces: [B, A, CC] }, 'A daha disarida: kayit kalir');
  const st = mergedState(state(all), half);
  const back = mergePlan(st, st.items.map((x) => x.id), all[1].id, {});
  assert.equal(rowsOf(back.item), rowsOf(src));
  assert.equal('rowOrder' in back.item, false);
  // v26 kaydi: kayit sahibi komutanlik ve kayitsiz parcalari (v26 boyle yazardi)
  const cmd = unit('i_komuta1', { forces: [{ typeId: HQ, count: 1 }], command: { level: 'army', order: { forces: [A, B, HQ] } } });
  const p1 = unit('i_parca01', { forces: [{ typeId: B, count: 2 }], commandId: cmd.id });
  const p2 = unit('i_parca02', { forces: [{ typeId: A, count: 5 }], commandId: cmd.id });
  const st2 = state([cmd, p1, p2]);
  const step = mergePlan(st2, [cmd.id, p1.id], p1.id, {});
  assert.deepEqual(step.item.forces.map((x) => x.typeId), [B, HQ]);
  // SPEC-v27 1.5: birinci kat v26 kuraliyla (p2 dogrudan bagli birlik, kayit kalir); ikinci kat ayni bilgiyi tasir (A satirda yok)
  assert.deepEqual(step.item.command.order, { forces: [A, B, HQ] }, 'v26 kaydi bagli parca kaldikca kalir');
  assert.deepEqual(step.item.rowOrder, { forces: [A, B, HQ] });
  const done = mergePlan(mergedState(st2, step), [p1.id, p2.id], p2.id, {});
  assert.deepEqual(done.item.forces.map((x) => x.typeId), [A, B, HQ]);
  assert.equal('rowOrder' in done.item, false);
  assert.equal(done.item.command.order, undefined, 'son birlesmede kayit kalkar (dogrudan bagli birlik kalmadi)');
  // bagli birlik kalmazsa v26 kurali command.order'i dusurur; bilgi ikinci katta (rowOrder) kalir, satirlar tasimiyorsa
  const loose = { ...p2, commandId: undefined };
  delete loose.commandId;
  const st3 = state([cmd, p1, loose]);
  const moved = mergePlan(st3, [cmd.id, p1.id], p1.id, {});
  assert.deepEqual(moved.item.rowOrder, { forces: [A, B, HQ] }, 'v26 kaydi kalan parcaya tasinir');
  assert.equal(moved.item.command.order, undefined, 'v26 kurali: dogrudan bagli birlik yok, kayit kalkar');
  const last = mergePlan(mergedState(st3, moved), [p1.id, loose.id], loose.id, {});
  assert.deepEqual([last.item.forces.map((x) => x.typeId), 'rowOrder' in last.item], [[A, B, HQ], false]);
});

test('1.4: normalize; gecersiz atilir, sinirlar, yukleme kirpmaz; alan yoksa eski oge bayt bayt ayni', () => {
  const old = unit('i_eskiogx1', { command: { level: 'custom', levelText: 'Cephe', order: { forces: [A] } }, forces: [{ typeId: A, count: 3 }], updatedAt: 1000 });
  const bytes = (x) => JSON.stringify({ ...x, updatedAt: 0 });
  assert.equal(bytes(normalizeItem(JSON.parse(JSON.stringify(old)))), bytes(old));
  assert.equal('rowOrder' in old, false);
  const rec = { forces: [B, A, HQ], repairs: [`${B}|2026-02-03`, B], recovering: [A, CC], embarked: { [SHIP]: [HELI, JET] } };
  const it = unit('i_kayitli1', { forces: [{ typeId: A, count: 3 }, { typeId: SHIP, count: 1, embarked: [{ typeId: JET, count: 2 }] }], repairs: [{ typeId: B, count: 1 }], rowOrder: rec });
  assert.deepEqual(it.rowOrder, rec);
  assert.equal(bytes(normalizeItem(JSON.parse(JSON.stringify(it)))), bytes(it), 'kayitli oge de kararli');
  const bad = unit('i_kayitli2', { rowOrder: { forces: [B, 'x', 3, B, A], repairs: 'x', recovering: [], embarked: { [SHIP]: [JET, '<b>'], 'yanlis anahtar': [JET], [HELI]: [] }, extra: [A] } });
  assert.deepEqual(bad.rowOrder, { forces: [B, A], embarked: { [SHIP]: [JET] } });
  assert.equal('rowOrder' in unit('i_kayitli3', { rowOrder: { forces: [] } }), false);
  assert.equal('rowOrder' in unit('i_kayitli4', { rowOrder: [A] }), false);
  // SPEC-v27 1.6 (gecis 4): yukleme kaydi kirpmaz; kirpma bilginin gerekip gerekmedigini bilen bolme ve birlesmenin isidir
  assert.deepEqual(unit('i_kayitli5', { forces: [{ typeId: B, count: 1 }, { typeId: A, count: 1 }], rowOrder: { forces: [B, A] } }).rowOrder, { forces: [B, A] });
  assert.deepEqual(unit('i_kayitli6', { forces: [{ typeId: A, count: 1 }, { typeId: B, count: 1 }], rowOrder: { forces: [B, A] } }).rowOrder, { forces: [B, A] }, 'celisen sira bilgi tasir');
  const long = unit('i_kayitli7', { rowOrder: { forces: Array.from({ length: 200 }, (_, i) => `unt_k${String(i).padStart(6, '0')}`) } });
  assert.equal(long.rowOrder.forces.length, 120);
  const ships = unit('i_kayitli8', { rowOrder: { embarked: Object.fromEntries(Array.from({ length: 80 }, (_, i) => [`unt_s${String(i).padStart(6, '0')}`, Array.from({ length: 40 }, (_, j) => `unt_w${String(j).padStart(6, '0')}`)])) } });
  assert.equal(Object.keys(ships.rowOrder.embarked).length, 60);
  assert.ok(Object.values(ships.rowOrder.embarked).every((x) => x.length === 24));
  // ikon olmayan ogede alan yok
  assert.equal('rowOrder' in normalizeItem({ type: 'circle', layerId: 'l_aaaaaa', geometry: { type: 'Point', coordinates: [1, 1] }, rowOrder: rec }), false);
});

// ---------------------------------------------------------------- sunucu: gercek islemler, demo cevresi, delege, geri al, yollar

// Demo komitesinin kiyi cevresi (tools/seed_demo.mjs konumlari): bolme bos bir haritada degil, dolu kiyida olcuyor
async function demoScene() {
  const { realScene } = await import('../yardimcilar/v25-gerial-gercek-ortak.js');
  const x = realScene();
  const at = (lng, lat) => ({ type: 'Point', coordinates: [lng, lat] });
  for (const [title, lng, lat] of [['Beyrut (Başkent)', 35.5018, 33.8938], ['UNIFIL Karargâhı', 35.1955, 33.1103], ['Amal Milis Hücresi', 35.33, 33.38], ['Darbe Planlama Evi', 35.51, 33.87]]) {
    x.act('item:create', { item: { type: 'marker', layerId: x.P, geometry: at(lng, lat), title } });
  }
  for (const [title, lng, lat, n] of [['A Ordusu', 35.59, 33.10, 620], ['B Ordusu', 35.59, 33.127, 1076], ['A Ordusu Topçusu', 35.60, 32.98, 10]]) {
    x.unit({ layerId: x.P, geometry: at(lng, lat), title, forces: [{ typeId: x.T, count: n }] });
  }
  x.H = x.act('unitType:create', { unitType: { name: 'Karargah', category: 'hq' } }).unitType.id;
  x.C = x.act('unitType:create', { unitType: { name: 'Topcu', category: 'artillery' } }).unitType.id;
  x.at = at;
  return x;
}
const ORDER_TEXT = (rec) => JSON.stringify(rec.forces);

test('1.6: sunucu; unit ve first bolmesi kaydi parcalara yazar, delege ve karsi taraf hic gormez, geri birlestir ozgun sira; geri al, ileri al, yeniden yukleme', async () => {
  const x = await demoScene();
  const { sameForDelegates } = await import('../../server/ops-helpers.js');
  const forces = [{ typeId: x.C, count: 0 }, { typeId: x.Z, count: 3 }, { typeId: x.T, count: 4000 }, { typeId: x.H, count: 1 }];
  const repairs = [{ typeId: x.Z, count: 2 }, { typeId: x.T, count: 9, readyOn: '2026-02-03' }];
  for (const keep of ['unit', 'first']) {
    const id = x.unit({ layerId: x.P, geometry: x.at(35.52, 33.88), title: `Kiyi ${keep}`, forces, repairs }); // Beyrut kiyisi
    const original = JSON.stringify(x.it(id));
    const sp = x.split(id, 3, x.admin, { keep, rows: [{ count: 3, pattern: '{ad} {n}', mode: 'number', value: 1 }], rest: keep === 'first' ? 'last' : 'main', command: undefined });
    const ids = [...new Set([id, ...sp.ids])];
    const record = { forces: [x.C, x.Z, x.T, x.H] };
    const recorded = ids.filter((i) => x.it(i).rowOrder);
    assert.ok(recorded.length >= 3, `${keep}: kayit parcalarda (${recorded.length})`);
    for (const i of recorded) assert.deepEqual(x.it(i).rowOrder.forces, record.forces, keep);
    for (const p of [x.own, x.foe]) {
      const view = x.see(p);
      assert.ok(ids.every((i) => view.items.some((it) => it.id === i)), 'parcalar gorunur (herkese acik katman)');
      for (const it of view.items) assert.equal('rowOrder' in it, false);
      assert.equal(JSON.stringify(view).includes(ORDER_TEXT(record)), false, 'kayit delege gorunumunde yok');
      assert.equal(JSON.stringify(view).includes('rowOrder'), false);
    }
    // kayit yalniz degisirse delege kopyasi ayni sayilir (updatedAt oynamaz)
    const one = x.it(recorded[0]);
    const { rowOrder: _r, ...bare } = one; // eslint-disable-line no-unused-vars
    assert.equal(sameForDelegates(one, bare), true);
    // geri birlestir: sunucu yolu, her into icin bir kez (geri alla)
    for (const into of ids) {
      x.merge(ids, into, x.admin);
      assert.equal(rowsOf(x.it(into)), rowsOf(JSON.parse(original)), `${keep} into ${into}`);
      assert.equal('rowOrder' in x.it(into), false, `${keep} into ${into}: artik kayit`);
      if (into === id && keep === 'unit') assert.equal(plainOf(x.it(into)), plainOf(JSON.parse(original)), 'oge bolmeden onceki hali');
      const merged = JSON.stringify(x.s.items.map((it) => ({ ...it, updatedAt: 0 })));
      x.undo();
      assert.ok(recorded.every((i) => JSON.stringify(x.it(i).rowOrder.forces) === ORDER_TEXT(record)), 'geri al kayitlari getirir');
      x.redo();
      assert.equal(JSON.stringify(x.s.items.map((it) => ({ ...it, updatedAt: 0 }))), merged, 'ileri al');
      x.undo();
    }
    // yeniden yukleme: kayitli parcalar ayni (geri alin geri koydugu ogenin anahtar sirasi yuklemede duzelir; v26'da da boyle)
    const live = JSON.stringify(canon(x.s.items));
    x.reload();
    assert.equal(JSON.stringify(canon(x.s.items)), live);
    x.undo();
    assert.equal(JSON.stringify(x.it(id)), original, 'bolme geri alinir');
    x.redo();
  }
});

test('1.7: oteki yollar; item:update ve seviye degisimi kaydi korur ve okumaz; kopyala/yapistir, sablon, proje, toplu ice aktarma', async () => {
  const x = await demoScene();
  const { templateFromSession, sessionFromTemplate } = await import('../../server/template.js');
  const { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } = await import('../../server/routes.js');
  const { makeProfile } = await import('../../server/ops.js');
  const forces = [{ typeId: x.Z, count: 1 }, { typeId: x.T, count: 1 }, { typeId: x.H, count: 1 }];
  const id = x.unit({ layerId: x.P, forces, recovering: [{ typeId: x.H, count: 1 }, { typeId: x.T, count: 1 }] });
  const sp = x.split(id, 3, x.admin, { keep: 'first', rows: [{ count: 3, mode: 'equal' }], command: undefined });
  const ids = sp.ids;
  const rec = { forces: [x.Z, x.T, x.H] };
  assert.deepEqual(ids.map((i) => x.it(i).rowOrder.forces), [rec.forces, rec.forces, rec.forces]);
  const p1 = ids[1];
  const before = x.it(p1).rowOrder;
  // item:update: yamadaki kayit okunmaz, eski kayit kalir; sayi degisimi (catisma kaybi gibi) kaydi bozmaz
  x.act('item:update', { id: p1, patch: { title: 'Yeni ad', rowOrder: { forces: [x.H, x.Z] } } });
  assert.deepEqual(x.it(p1).rowOrder, before);
  x.act('item:update', { id: p1, patch: { forces: x.it(p1).forces.map((f) => ({ ...f, count: f.count + 5 })) } });
  assert.deepEqual(x.it(p1).rowOrder, before, 'sayi degisti, sira ipucu kalir');
  // seviye degisimi (komutanlik penceresi) kaydi korur
  x.act('command:create', { itemId: ids[2], level: 'corps' });
  assert.deepEqual([x.it(ids[2]).command, x.it(ids[2]).rowOrder], [{ level: 'corps' }, before]);
  x.undo();
  // kopyala / yapistir: istekteki kayit okunmaz, ayni komitede kaynaginki; baska komitenin kopyasinda kayit yok
  const strip = (it) => { const { id: _i, createdBy: _c, createdAt: _a, updatedAt: _u, ...rest } = it; return rest; }; // eslint-disable-line no-unused-vars
  const forged = ids.map((i) => ({ ...strip(x.it(i)), rowOrder: { forces: [x.H, x.T, x.Z] } }));
  const copied = x.act('items:createMany', { items: forged, copyOf: ids, copySid: x.s.id }).ids;
  assert.deepEqual(copied.map((c) => x.it(c).rowOrder), ids.map((i) => x.it(i).rowOrder), 'kopyanin kaydi kaynaginki');
  const foreign = x.act('items:createMany', { items: forged, copyOf: ids, copySid: 's_baskakomite' }).ids;
  assert.ok(foreign.every((c) => !('rowOrder' in x.it(c))), 'baska komiteden kopya kayitsiz');
  const single = x.act('item:create', { item: forged[0] }).item;
  assert.equal('rowOrder' in single, false, 'tekli olusturma istekteki kaydi okumaz');
  const back = (s, list, into) => {
    const plan = mergePlan(s, list, into, {});
    assert.equal(plan.error, undefined, JSON.stringify(plan.error));
    return plan.item;
  };
  assert.deepEqual(back(x.s, copied, copied[2]).forces.map((f) => f.typeId), rec.forces, 'kopyalarin geri birlestirmesi ozgun sira');
  // SPEC-v27 1.7 c (gecis 4): yama satirlari degistirse de kayit kalir; satirlarla celisen kismi ikinci kat oldugu icin yok sayilir
  x.act('item:update', { id: copied[1], patch: { forces: [{ typeId: x.Z, count: 1 }, { typeId: x.T, count: 1 }, { typeId: x.H, count: 1 }] } });
  assert.deepEqual((x.it(copied[1]).rowOrder || {}).forces, rec.forces, 'kayit kalir');
  // sablon: forces sirasi gelir, silinen iyilesen dizisinin kaydi duser
  const withRec = ids.find((i) => x.it(i).rowOrder && x.it(i).rowOrder.recovering);
  assert.ok(withRec, 'iyilesen kaydi olan parca');
  const { doc } = templateFromSession(x.s);
  const tplItem = doc.items.find((it) => it.id === withRec);
  assert.deepEqual(tplItem.rowOrder, { forces: rec.forces });
  const fromTpl = sessionFromTemplate(JSON.parse(JSON.stringify(doc)), { name: 'Yeni', admin: makeProfile({ username: 'yeni', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' }) });
  assert.deepEqual(back(fromTpl, ids, ids[1]).forces.map((f) => f.typeId), rec.forces);
  // proje disa / ice aktarma
  const project = JSON.parse(JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...x.s }));
  const fromFile = sessionFromProject(project);
  assert.deepEqual(ids.map((i) => fromFile.items.find((it) => it.id === i).rowOrder), ids.map((i) => x.it(i).rowOrder));
  const imp = back(fromFile, ids, ids[2]);
  assert.deepEqual([imp.forces.map((f) => f.typeId), imp.recovering], [rec.forces, [{ typeId: x.H, count: 1 }, { typeId: x.T, count: 1 }]]);
  // toplu ice aktarma (dis dosya): savas alanlari gibi kayit da alinmaz
  x.act('bulk:import', { items: [{ ...strip(x.it(ids[0])), title: 'Ice aktarilan' }] });
  const imported = x.s.items[x.s.items.length - 1];
  assert.equal(imported.title, 'Ice aktarilan');
  assert.equal('rowOrder' in imported, false);
});

// ---------------------------------------------------------------- dogrulama gecis 2: v26 ile bolunmus komutanlik parcalari

// v26 (2a8b957) bolmesinin ciktisi: satirlar v27'ninkiyle ayni, sira kaydi yalniz kaynagin kimligini tasiyan alicinin
// command.order'inda (2a8b957 units-split.js withOrder; kayit islevi donmus kopyadan). 22.561 rastgele bolmede gercek 2a8b957
// splitItem ciktisiyla bayt bayt ayni oldugu denetlendi (docs/denetim/v27-2026-11-27/duzeltme.md gecis 2).
function asV26(src, r) {
  const strip = (it) => { const { rowOrder: _r, ...rest } = it; return rest; }; // eslint-disable-line no-unused-vars
  const hasMain = r.main !== r.parts[0];
  const parts = r.parts.map(strip);
  const main = hasMain ? strip(r.main) : parts[0];
  if (main.command && typeof main.command === 'object') {
    const { order: _o, ...command } = main.command; // eslint-disable-line no-unused-vars
    const order = splitOrderV26(src, hasMain ? [main, ...parts] : parts, src.command ? src.command.order : null);
    main.command = order ? { ...command, order } : command;
  }
  return { ...r, main, parts };
}

// Bir ogeler kumesinin butun parca parca birlestirme yollari (her alt kume, her into, istek sirasi duz ve ters); yaprak: tek oge.
// visit(oge, yol). Her adimdan sonra ogeler diskten yuklenmis gibi normalizeItem'den gecer (sunucu yuklemesi)
function everyMerge(items, visit, path = []) {
  if (items.length === 1) { visit(items[0], path); return; }
  const ids = items.map((x) => x.id);
  for (let mask = 1; mask < 1 << ids.length; mask++) {
    const pick = ids.filter((_, i) => mask & (1 << i));
    if (pick.length < 2) continue;
    for (const into of pick) {
      for (const ask of [pick, [...pick].reverse()]) {
        const plan = mergePlan(state(items), ask, into, {});
        assert.equal(plan.error, undefined, JSON.stringify(plan.error));
        const next = mergedState(state(items), plan).items.map((x) => normalizeItem(JSON.parse(JSON.stringify(x))));
        everyMerge(next, visit, [...path, `${ask.map((id) => id.slice(-3)).join('+')}>${into.slice(-3)}`]);
      }
    }
  }
}

// Demo komitesinin Beyrut ve Sayda kiyisindaki iki v26 komutanlik bolmesi (dogrulama raporunun canli yeniden uretimi)
const LEGACY = [
  { name: 'Beyrut keepHq', forces: [{ typeId: CC, count: 0 }, { typeId: D, count: 3 }, { typeId: B, count: 2 }, { typeId: A, count: 4000 }, { typeId: HQ, count: 1 }],
    plan: { keep: 'command', keepHq: true, command: { level: 'brigade' }, rows: [{ count: 2, mode: 'number', value: 1 }], rest: 'main', spreadKm: 1 } },
  { name: 'Sayda esit', forces: [{ typeId: D, count: 0 }, { typeId: B, count: 1 }, { typeId: A, count: 3 }, { typeId: CC, count: 2 }],
    plan: { keep: 'command', command: { level: 'brigade' }, rows: [{ count: 3, mode: 'equal' }], rest: 'main', spreadKm: 1 } },
  { name: 'Beyrut onarimli', forces: [{ typeId: CC, count: 0 }, { typeId: D, count: 3 }, { typeId: B, count: 2 }, { typeId: A, count: 4000 }, { typeId: HQ, count: 1 }],
    repairs: [{ typeId: B, count: 1 }, { typeId: A, count: 40, readyOn: '2026-02-03' }, { typeId: CC, count: 2 }],
    plan: { keep: 'command', keepHq: true, command: { level: 'brigade' }, rows: [{ count: 3, mode: 'percent', value: 30 }], rest: 'main', spreadKm: 1 } },
];

test('gecis 2: v26 komutanlik bolmesinin kayitsiz parcalari; her parca parca birlestirme yolu ozgun sira, artik kayit yok', () => {
  for (const c of LEGACY) {
    const src = unit('i_kaynak1', { forces: c.forces, ...(c.repairs ? { repairs: c.repairs } : {}) });
    const r = asV26(src, splitItem(src, c.plan, TYPES));
    const all = receivers(r).map((x, i) => (i ? normalizeItem({ ...x }) : x));
    assert.ok(all[0].command.order && all.slice(1).every((x) => x.commandId === all[0].id && !x.rowOrder), `${c.name}: v26 bicimi`);
    const bad = [];
    let paths = 0;
    everyMerge(all, (fin, path) => {
      paths++;
      if (rowsOf(fin) !== rowsOf(src) || fin.rowOrder || (fin.command && fin.command.order)) bad.push(`${path.join(' ')}: ${rowsOf(fin)} ${JSON.stringify(fin.rowOrder || (fin.command || {}).order || null)}`);
    });
    assert.ok(paths > 20, `${c.name}: ${paths} yol`);
    assert.equal(bad.length, 0, `${c.name}: ${bad.length} / ${paths} bozuk\n  ozgun ${rowsOf(src)}\n  ${bad.slice(0, 3).join('\n  ')}`);
  }
});

// Rastgele capraz kosu: v26 boler (benzetim), v27 parca parca birlestirir; arada diskten yukleme
function crossFuzz(seed, runs) {
  const rnd = rng(seed);
  const seen = { merges: 0, command: 0, keepHq: 0, byType: 0, piecewise: 0, legacySrc: 0, zero: 0, reload: 0, held: 0 };
  const bad = { order: [], zero: 0, lost: 0, residual: [], other: { n: 0, bad: 0 } };
  for (let k = 0; k < runs; k++) {
    const keep = KEEPS[k % 3];
    const withCommand = keep !== 'command' && !rnd(2);
    const legacySrc = !rnd(4);
    let src = randomSource(rnd, !!rnd(2), withCommand || legacySrc ? { command: { level: 'corps' } } : {});
    if (legacySrc) src = unit('i_kaynak1', { ...src, command: { level: 'corps', order: { forces: src.forces.map((x) => x.typeId) } } });
    const plan = randomPlan(rnd, keep);
    const split = splitItem(src, plan, TYPES);
    if (split.error) continue;
    const r = asV26(src, split);
    let items = receivers(r).map((x, i) => (i ? normalizeItem({ ...x }) : x));
    if (items.length < 2) continue;
    const want = tally(items);
    let steps = 0;
    while (items.length > 1) {
      const pick = shuffle(rnd, items.map((x) => x.id)).slice(0, rnd(3) ? 2 + rnd(items.length - 1) : items.length);
      const into = pick[rnd(pick.length)];
      const m = mergePlan(state(items), pick, into, {});
      if (m.error) { items = null; break; }
      items = mergedState(state(items), m).items;
      if (m.item.command && m.item.command.order) seen.held++;
      steps++;
      if (!rnd(5)) { items = items.map((x) => normalizeItem(JSON.parse(JSON.stringify(x)))); seen.reload++; }
    }
    if (!items) continue;
    const fin = items[0];
    seen.merges++;
    if (tally([fin]) !== want) bad.lost++;
    const ok = rowsOf(fin) === rowsOf(src);
    if (keep !== 'command') { bad.other.n++; if (!ok) bad.other.bad++; continue; }
    seen.command++;
    if (plan.keepHq) seen.keepHq++;
    if (plan.byType) seen.byType++;
    if (steps > 1) seen.piecewise++;
    if (legacySrc) seen.legacySrc++;
    if ((src.forces || []).some((x) => x.count === 0)) seen.zero++;
    if (!ok) {
      const nonzero = (it) => JSON.stringify((it.forces || []).filter((x) => x.count > 0));
      if (nonzero(fin) === nonzero(src) && JSON.stringify(fin.repairs) === JSON.stringify(src.repairs)) bad.zero++;
      bad.order.push(`#${k}${plan.keepHq ? ' hq' : ''}${plan.byType ? ' tur' : ''} adim ${steps}\n  ${rowsOf(src)}\n  ${rowsOf(fin)}`);
    }
    if (fin.rowOrder || (fin.command && fin.command.order)) bad.residual.push(`#${k} ${JSON.stringify(fin.rowOrder || fin.command.order)}`);
  }
  return { seen, bad };
}

test('gecis 2: rastgele capraz kosu (v26 boler, v27 birlestirir); komutanlik bolmesinde bozuk 0, artik kayit 0, sayi tam', (t) => {
  const { seen, bad } = crossFuzz(303, 9000);
  t.diagnostic(`${JSON.stringify(seen)} bozuk ${bad.order.length} (yalniz 0 satir ${bad.zero}) artik ${bad.residual.length} kayip ${bad.lost}`);
  t.diagnostic(`unit/first (v26'da da bilgisiz, olcu): ${bad.other.bad} / ${bad.other.n}`);
  assert.equal(bad.lost, 0, 'sayi korunumu');
  assert.equal(bad.order.length, 0, `${bad.order.length} / ${seen.command}\n${bad.order.slice(0, 3).join('\n')}`);
  assert.equal(bad.residual.length, 0, bad.residual.slice(0, 3).join('\n'));
  assert.ok(seen.command > 1500 && seen.keepHq > 300 && seen.byType > 150 && seen.piecewise > 600 && seen.legacySrc > 200 && seen.zero > 300 && seen.reload > 500, JSON.stringify(seen));
});

test('gecis 2: sunucu; demo kiyisinda v26 dosyasi (komutanlik bolmesi), yeniden yukleme, once komutanlik + parca, sonra kalan parcaya; delege kaydi gormez', async () => {
  const x = await demoScene();
  const forces = [{ typeId: x.C, count: 0 }, { typeId: x.Z, count: 3 }, { typeId: x.T, count: 4000 }, { typeId: x.H, count: 1 }];
  const id = x.unit({ layerId: x.P, geometry: x.at(35.47, 33.905), title: 'Kiyi komutanlik', forces }); // Beyrut kiyisi
  const original = x.it(id);
  const sp = x.split(id, 2, x.admin, { keep: 'command', keepHq: true, command: { level: 'brigade' }, rows: [{ count: 2, pattern: '{ad} {n}', mode: 'number', value: 1 }], rest: 'main' });
  const [p1, p2] = sp.ids.filter((i) => i !== id);
  // 2a8b957 sunucusunun yazacagi hal: kayit komutanligin command.order'inda, parcalarda kayit yok
  const order = splitOrderV26(original, [id, p1, p2].map((i) => x.it(i)), null);
  assert.deepEqual(order, { forces: [x.C, x.Z, x.T, x.H] });
  for (const it of x.s.items) delete it.rowOrder;
  x.it(id).command = { ...x.it(id).command, order };
  x.reload();
  assert.deepEqual(x.it(id).command.order, order, 'yuklemede command.order kalir');
  x.merge([id, p1], id, x.admin);
  for (const p of [x.own, x.foe]) {
    const text = JSON.stringify(x.see(p));
    assert.equal(text.includes('rowOrder') || text.includes(JSON.stringify(order.forces)), false, 'delege kaydi gormez');
  }
  x.reload();
  x.merge([id, p2], p2, x.admin);
  assert.equal(rowsOf(x.it(p2)), rowsOf(original), 'obus 0 satiri ve sira');
  assert.equal('rowOrder' in x.it(p2), false);
  assert.equal(x.it(p2).command && x.it(p2).command.order, undefined, 'artik kayit yok');
  x.undo();
  x.merge([id, p2], id, x.admin);
  assert.equal(rowsOf(x.it(id)), rowsOf(original), 'komutanliga da ozgun sira');
  assert.equal(x.it(id).command.order, undefined);
});

// v26 komutanligi v27'de yeniden bolunur (keep: 'command'): kayitsiz v26 parcalari hala ona bagli. Durum (around) sunucudaki gibi verilir
function resplitFuzz(seed, runs) {
  const rnd = rng(seed);
  const seen = { cases: 0, held: 0, byType: 0, keepHq: 0, reload: 0 };
  const bad = [];
  let lost = 0;
  for (let k = 0; k < runs; k++) {
    const src = randomSource(rnd, !!rnd(2), { command: { level: 'corps' } });
    const split = splitItem(src, randomPlan(rnd, 'command'), TYPES);
    if (split.error) continue;
    const first = asV26(src, split);
    const v26 = receivers(first).map((x, i) => (i ? normalizeItem({ ...x }) : x));
    if (v26.length < 3 || !v26[0].command.order) continue;
    const plan = randomPlan(rnd, KEEPS[rnd(2)]);
    const again = splitItem(v26[0], plan, TYPES, { around: state(v26) });
    if (again.error) continue;
    const fresh = receivers(again).map((x, i) => (i ? normalizeItem({ ...x, id: `i_yeni${String(i).padStart(4, '0')}` }) : x));
    let items = [...fresh, ...v26.slice(1)];
    if (fresh[0].command && fresh[0].command.order) seen.held++;
    const want = tally(items);
    while (items.length > 1) {
      const pick = shuffle(rnd, items.map((x) => x.id)).slice(0, 2 + rnd(items.length - 1));
      const m = mergePlan(state(items), pick, pick[rnd(pick.length)], {});
      if (m.error) { items = null; break; }
      items = mergedState(state(items), m).items;
      if (!rnd(4)) { items = items.map((x) => normalizeItem(JSON.parse(JSON.stringify(x)))); seen.reload++; }
    }
    if (!items) continue;
    seen.cases++;
    if (plan.byType) seen.byType++;
    if (plan.keepHq) seen.keepHq++;
    if (tally(items) !== want) lost++;
    const fin = items[0];
    if (rowsOf(fin) !== rowsOf(src) || fin.rowOrder || (fin.command && fin.command.order)) bad.push(`#${k} ${plan.keep}\n  ${rowsOf(src)}\n  ${rowsOf(fin)} ${JSON.stringify(fin.rowOrder || (fin.command || {}).order || null)}`);
  }
  return { seen, bad, lost };
}

test('gecis 2: v26 komutanligi v27de yeniden bolunur; bagli kayitsiz v26 parcalariyla her birlestirme ozgun sira, artik kayit 0', (t) => {
  const { seen, bad, lost } = resplitFuzz(505, 6000);
  t.diagnostic(`${JSON.stringify(seen)} bozuk ${bad.length} kayip ${lost}`);
  assert.equal(lost, 0);
  assert.equal(bad.length, 0, `${bad.length} / ${seen.cases}\n${bad.slice(0, 3).join('\n')}`);
  assert.ok(seen.cases > 800 && seen.held > 400 && seen.byType > 60 && seen.keepHq > 50 && seen.reload > 400, JSON.stringify(seen));
});

test('gecis 2: sunucu; v26 komutanligi demo kiyisinda v27de yeniden bolunur, bagli v26 parcalari varken kayit command.orderda kalir; birinci kat v26 kosuluyla yazilir', async () => {
  const x = await demoScene();
  const forces = [{ typeId: x.C, count: 0 }, { typeId: x.Z, count: 3 }, { typeId: x.T, count: 4000 }, { typeId: x.H, count: 1 }];
  const id = x.unit({ layerId: x.P, geometry: x.at(35.47, 33.905), title: 'Kiyi komutanlik', forces }); // Beyrut kiyisi
  const original = x.it(id);
  const sp = x.split(id, 2, x.admin, { keep: 'command', keepHq: true, command: { level: 'brigade' }, rows: [{ count: 2, pattern: '{ad} {n}', mode: 'number', value: 1 }], rest: 'main' });
  const old = sp.ids.filter((i) => i !== id);
  const order = splitOrderV26(original, [id, ...old].map((i) => x.it(i)), null);
  for (const it of x.s.items) delete it.rowOrder;
  x.it(id).command = { ...x.it(id).command, order };
  x.reload();
  // komutanligin kalanini (karargah, obus 0) yeniden bol: karargah yeni parcaya
  const again = x.split(id, 1, x.admin, { keep: 'command', command: { level: 'brigade' }, rows: [{ count: 1, pattern: '{ad} {n}', mode: 'number', value: 1 }], rest: 'main' });
  const fresh = again.ids.filter((i) => i !== id);
  assert.deepEqual(x.it(id).command.order, order, 'bagli v26 parcalari varken kayit kirpilmadan komutanlikta');
  assert.equal('rowOrder' in x.it(id), false);
  x.reload();
  const all = [id, ...fresh, ...old];
  x.merge([id, old[0]], old[0], x.admin);
  x.merge(all.filter((i) => x.it(i)), old[1], x.admin);
  assert.equal(rowsOf(x.it(old[1])), rowsOf(original), 'obus 0 satiri ve sira');
  assert.equal('rowOrder' in x.it(old[1]), false);
  assert.equal(x.it(old[1]).command && x.it(old[1]).command.order, undefined, 'artik kayit yok');
  // SPEC-v27 1.4 a (gecis 4): birinci kat 2a8b957 kosuluyla yazilir; eski kayit varsa komutanlik kaydi bagli birlik olsun olmasin
  // yazilir (v26 da boyle), parcalara command gitmez
  const lone = unit('i_yalniz01', { forces: [{ typeId: B, count: 3 }, { typeId: A, count: 4 }], command: { level: 'army', order: { forces: [B, A] } } });
  const other = unit('i_baskasi1', { commandId: 'i_baskakom' });
  for (const around of [state([lone, other]), null]) {
    const r = splitItem(lone, { keep: 'command', command: { level: 'army' }, rows: [{ count: 2, mode: 'equal' }], rest: 'main', spreadKm: 1 }, TYPES, { around });
    assert.deepEqual(r.main.command.order, splitOrderV26(lone, [r.main, ...r.parts], lone.command.order));
    assert.ok(r.parts.every((p) => !p.command || p.command.order === undefined));
  }
});

// ---------------------------------------------------------------- dogrulama gecis 3: v26 parcasi v27'de yeniden bolunur

// v26 komutanlik bolmesinin parcalari komutanliksiz birlesince sonuc gecici olarak yanlis siradadir (v26'da da; v26 son birlesmede
// komutanligin command.order'iyla duzeltir). O ara parca v27'de bolunurse yeni parcalarin rowOrder'i o yanlis sirayi tasir; son
// birlesme v26 kaydina gore yapilmali (SPEC-v27 1.6 b). Demo kiyisindaki bolmeler ve dogrulama raporunun yeniden bolme planlari
const RESPLIT = [
  { keep: 'unit', rows: [{ count: 1, mode: 'percent', value: 10 }], rest: 'main', spreadKm: 1 },
  { keep: 'first', rows: [{ count: 2, mode: 'equal' }], rest: 'last', spreadKm: 1 },
  { keep: 'first', byType: true, spreadKm: 1 },
];
const LEGACY3 = [...LEGACY,
  { name: 'Beyrut ture gore', forces: LEGACY[0].forces, plan: { keep: 'command', byType: true, command: { level: 'brigade' }, spreadKm: 1 } },
  { name: 'Sur keepHq esit', forces: [{ typeId: CC, count: 1 }, { typeId: D, count: 3 }, { typeId: B, count: 2 }, { typeId: A, count: 4000 }, { typeId: HQ, count: 1 }],
    plan: { keep: 'command', keepHq: true, command: { level: 'brigade' }, rows: [{ count: 3, mode: 'equal' }], rest: 'main', spreadKm: 1 } },
];
const reload = (items) => items.map((x) => normalizeItem(JSON.parse(JSON.stringify(x))));
// v26 bolmesinin alicilari; parcalar i_eski kimligiyla (receivers'in i_parca adlari yeniden bolmede yeni parcalara kalir)
const legacyItems = (r) => reload(receivers(r).map((x, i) => (i ? { ...x, id: `i_eski${String(i).padStart(4, '0')}` } : x)));
const subsetsOf = (ids) => {
  const out = [];
  for (let m = 1; m < 1 << ids.length; m++) { const s = ids.filter((_, i) => m & (1 << i)); if (s.length >= 2) out.push(s); }
  return out;
};

test('gecis 3: v26 parcalari komutanliksiz birlesir, ara parca v27de yeniden bolunur; her son birlestirme ozgun sira, artik kayit yok', () => {
  const seen = { cases: 0, finals: 0, piecewise: 0 };
  const bad = [];
  for (const c of LEGACY3) {
    const src = unit('i_kaynak1', { forces: c.forces, ...(c.repairs ? { repairs: c.repairs } : {}) });
    const r = asV26(src, splitItem(src, c.plan, TYPES));
    const v26 = legacyItems(r);
    assert.ok(v26[0].command.order && v26.slice(1).every((x) => x.commandId === v26[0].id && !x.rowOrder), `${c.name}: v26 bicimi`);
    for (const sub of subsetsOf(v26.slice(1).map((x) => x.id))) {
      for (const mid of sub) {
        const m1 = mergePlan(state(v26), sub, mid, {}); // komutanliksiz ara birlesme (v26'da ya da v27'de ayni satirlar)
        assert.equal(m1.error, undefined);
        const items1 = reload(mergedState(state(v26), m1).items);
        for (const plan of RESPLIT) {
          const again = splitItem(items1.find((x) => x.id === mid), plan, TYPES, { around: state(items1) });
          if (again.error) continue;
          seen.cases++;
          const fresh = receivers(again).map((x, i) => (x === again.main ? x : { ...normalizeItem(x), id: `i_yeni${String(i).padStart(4, '0')}` }));
          const items2 = reload([...items1.filter((x) => x.id !== mid), ...fresh]);
          const check = (fin, how) => {
            if (rowsOf(fin) !== rowsOf(src) || fin.rowOrder || (fin.command && fin.command.order)) {
              bad.push(`${c.name} ara ${sub.map((id) => id.slice(-3)).join('+')}>${mid.slice(-3)} ${plan.keep}${plan.byType ? ' tur' : ''} ${how}\n  ozgun ${rowsOf(src)}\n  sonuc ${rowsOf(fin)} ${JSON.stringify(fin.rowOrder || (fin.command || {}).order || null)}`);
            }
          };
          for (const to of items2.map((x) => x.id)) {
            const m2 = mergePlan(state(items2), items2.map((x) => x.id), to, {});
            assert.equal(m2.error, undefined);
            seen.finals++;
            check(normalizeItem(m2.item), `hepsi > ${to.slice(-3)}`);
          }
          if (items2.length <= 4) everyMerge(items2, (fin, path) => { seen.piecewise++; check(fin, path.join(' ')); });
        }
      }
    }
  }
  assert.ok(seen.cases > 100 && seen.finals > 400 && seen.piecewise > 5000, JSON.stringify(seen));
  assert.equal(bad.length, 0, `${bad.length} / ${seen.finals + seen.piecewise} bozuk ${JSON.stringify(seen)}\n${bad.slice(0, 4).join('\n')}`);
});

// Derin rastgele capraz kosu: v26 komutanlik bolmesi (benzetim), sonra v27'de rastgele ara birlesmeler ve yeniden bolmeler (her kip,
// durumla), arada diskten yukleme, sonunda parca parca geri birlestirme
// Gecis 5: eslestirilmis. Ayni kararlar v27'de ve 2a8b957'nin donmus kopyasinda (V26) adim adim; ilk bolme v26'dir (asV26). Olcu
// SPEC-v27 1.1 b: v27, v26'nin dogru verdigi hicbir sonucu bozmaz (worse 0). v26'nin de bozuk verdigi sonuc ayri sayilir (both)
function deepFuzz(seed, runs) {
  const rnd = rng(seed);
  const seen = { cases: 0, resplits: 0, midMerges: 0, cmdOut: 0, reload: 0, keepHq: 0, byType: 0, zero: 0, diverged: 0, both: 0, better: 0 };
  const bad = [];
  let lost = 0;
  let left = 0;
  for (let k = 0; k < runs; k++) {
    const src = randomSource(rnd, !!rnd(2), { command: { level: 'corps' } });
    const plan0 = randomPlan(rnd, 'command');
    const split = splitItem(src, plan0, TYPES);
    if (split.error) continue;
    let items = legacyItems(asV26(src, split));
    if (items.length < 3 || !items[0].command.order) continue;
    let old = items.map((x) => ({ ...x }));
    const want = tally(items);
    let fresh = 0;
    let resplits = 0;
    let mids = 0;
    let diverged = false;
    const mergeBoth = (pick, into) => {
      const m = mergePlan(state(items), pick, into, {});
      const o = mergePlanV26(state(old), pick, into, {});
      if (!!m.error !== !!o.error) diverged = true;
      if (m.error || o.error) return false;
      items = mergedState(state(items), m).items;
      old = mergedStateV26(state(old), o).items;
      return true;
    };
    for (let step = 0, n = 1 + rnd(5); step < n && !diverged; step++) {
      const live = items.filter((x) => (x.forces || []).some((f) => f.count > 0));
      if (rnd(2) && live.length) {
        const it = live[rnd(live.length)];
        const plan = randomPlan(rnd, KEEPS[rnd(3)]);
        const again = splitItem(it, plan, TYPES, { around: state(items) });
        const twin = splitItemV26(old.find((x) => x.id === it.id), plan, TYPES, { around: state(old) });
        if (!!again.error !== !!twin.error) diverged = true;
        if (again.error || twin.error) continue;
        if (plan.keep === 'command') seen.cmdOut++;
        const name = () => `i_yeni${String(fresh++).padStart(4, '0')}`;
        const ids = receivers(again).map((x) => (x === again.main ? x.id : name()));
        const parts = receivers(again).map((x, i) => (x === again.main ? x : { ...normalizeItem(x), id: ids[i] }));
        const parts26 = receivers(twin).map((x, i) => (x === twin.main ? x : { ...normalizeItem(x), id: ids[i] }));
        items = [...items.filter((x) => x.id !== it.id), ...parts];
        old = [...old.filter((x) => x.id !== it.id), ...parts26];
        resplits++;
      } else if (items.length > 2) {
        const pool = rnd(3) ? items.filter((x) => !x.command) : items; // cogu ara birlesme komutanliksiz
        if (pool.length < 2) continue;
        const pick = shuffle(rnd, pool.map((x) => x.id)).slice(0, 2 + rnd(Math.min(3, pool.length - 1)));
        if (mergeBoth(pick, pick[rnd(pick.length)])) mids++;
      }
      if (!rnd(3)) { items = reload(items); old = reload(old); seen.reload++; }
    }
    if (!resplits) continue;
    while (items.length > 1 && !diverged) {
      const pick = shuffle(rnd, items.map((x) => x.id)).slice(0, 2 + rnd(items.length - 1));
      if (!mergeBoth(pick, pick[rnd(pick.length)])) { items = null; break; }
      if (!rnd(4)) { items = reload(items); old = reload(old); seen.reload++; }
    }
    if (diverged) { seen.diverged++; continue; }
    if (!items) continue;
    seen.cases++;
    seen.resplits += resplits;
    seen.midMerges += mids;
    if (plan0.keepHq) seen.keepHq++;
    if (plan0.byType) seen.byType++;
    if ((src.forces || []).some((x) => x.count === 0)) seen.zero++;
    if (tally(items) !== want) lost++;
    const fin = items[0];
    if (fin.rowOrder || (fin.command && fin.command.order)) left++;
    const okA = rowsOf(fin) === rowsOf(src);
    const okB = old.length === 1 && rowsOf(old[0]) === rowsOf(src);
    if (!okA && okB) bad.push(`#${k}\n  ${rowsOf(src)}\n  v27 ${rowsOf(fin)}\n  v26 ${rowsOf(old[0])}`);
    else if (!okA) seen.both++;
    else if (!okB) seen.better++;
  }
  return { seen, bad, lost, left };
}

test('gecis 3: derin rastgele capraz kosu, eslestirilmis (v26 komutanlik bolmesi, v27de ara birlesme ve yeniden bolme); v27 kotu v26 dogru 0, artik kayit 0, sayi tam', (t) => {
  const { seen, bad, lost, left } = deepFuzz(707, 6000);
  t.diagnostic(`${JSON.stringify(seen)} v27 kotu v26 dogru ${bad.length} kayip ${lost} artik ${left}`);
  assert.equal(lost, 0);
  assert.equal(left, 0, 'artik kayit');
  assert.equal(seen.diverged, 0, 'v26 ve v27 ayni islemleri kabul eder');
  assert.equal(bad.length, 0, `${bad.length} / ${seen.cases}\n${bad.slice(0, 3).join('\n')}`);
  assert.ok(seen.cases > 2000 && seen.resplits > 3000 && seen.midMerges > 1500 && seen.keepHq > 500 && seen.byType > 300 && seen.zero > 300 && seen.better > 50, JSON.stringify(seen));
});

test('gecis 3: sunucu; demo kiyisinda v26 parcalari komutanliksiz birlesir, o parca first ile yeniden bolunur, hepsi ona ve komutanliga; delege kaydi gormez', async () => {
  const x = await demoScene();
  const MG = x.act('unitType:create', { unitType: { name: 'Agir makineli', category: 'machine_gun' } }).unitType.id;
  const MIL = x.act('unitType:create', { unitType: { name: 'Milis', category: 'militia' } }).unitType.id;
  // dogrulama raporunun canli yeniden uretimi: A Beyrut (obus 0, makineli 3, T-55 2, milis 4000, karargah 1; keepHq, 2 x 1), B Sayda
  for (const [name, lng, lat, forces, plan, [pi, qi]] of [
    ['Beyrut', 35.47, 33.905, [{ typeId: x.C, count: 0 }, { typeId: MG, count: 3 }, { typeId: x.Z, count: 2 }, { typeId: MIL, count: 4000 }, { typeId: x.H, count: 1 }],
      { keep: 'command', keepHq: true, command: { level: 'brigade' }, rows: [{ count: 2, pattern: '{ad} {n}', mode: 'number', value: 1 }], rest: 'main' }, [0, 1]],
    ['Sayda', 35.37, 33.563, [{ typeId: x.C, count: 0 }, { typeId: MG, count: 3 }, { typeId: x.Z, count: 2 }, { typeId: MIL, count: 4000 }, { typeId: x.T, count: 7 }],
      { keep: 'command', command: { level: 'brigade' }, rows: [{ count: 3, pattern: '{ad} {n}', mode: 'equal' }], rest: 'main' }, [2, 1]],
  ]) {
    const id = x.unit({ layerId: x.P, geometry: x.at(lng, lat), title: `${name} kiyi`, forces });
    const original = x.it(id);
    const sp = x.split(id, 2, x.admin, plan);
    const old = sp.ids.filter((i) => i !== id);
    // 2a8b957 sunucusunun yazacagi hal: kayit komutanligin command.order'inda, parcalarda kayit yok
    const order = splitOrderV26(original, [id, ...old].map((i) => x.it(i)), null);
    assert.ok(order, name);
    for (const it of x.s.items) delete it.rowOrder;
    x.it(id).command = { ...x.it(id).command, order };
    x.reload();
    // komutanliksiz ara birlesme: sonuc v26'daki gibi gecici olarak yanlis sirada olabilir. Gecis 5'ten beri v27 bagli olunan
    // komutanligin kaydini okumaz (SPEC-v27 1.3 d): o kayit baska bir birligin sirasi da olabilir; ara sira v26 ile ayni
    const [p, q] = [old[pi], old[qi]];
    const v26 = mergePlanV26(x.s, [p, q], p, {});
    x.merge([p, q], p, x.admin);
    assert.equal(rowsOf(x.it(p)), rowsOf(v26.item), `${name}: ara sira v26 ile ayni`);
    x.reload();
    const again = x.split(p, 2, x.admin, { keep: 'first', rows: [{ count: 2, pattern: '{ad} {n}', mode: 'equal' }], rest: 'last' });
    const fresh = again.ids.filter((i) => i !== p);
    for (const who of [x.own, x.foe]) {
      const text = JSON.stringify(x.see(who));
      assert.equal(text.includes('rowOrder') || text.includes(JSON.stringify(order.forces)), false, `${name}: delege kaydi gormez`);
    }
    x.reload();
    const all = [id, p, ...fresh, ...old.filter((i) => i !== p && i !== q)];
    x.merge(all, p, x.admin);
    assert.equal(rowsOf(x.it(p)), rowsOf(original), `${name}: hepsi o parcaya; 0 satiri ve sira`);
    assert.equal('rowOrder' in x.it(p), false, `${name}: artik kayit yok`);
    assert.equal(x.it(p).command && x.it(p).command.order, undefined, `${name}: artik v26 kaydi yok`);
    x.undo();
    x.merge(all, id, x.admin);
    assert.equal(rowsOf(x.it(id)), rowsOf(original), `${name}: hepsi komutanliga`);
    assert.equal('rowOrder' in x.it(id) || !!x.it(id).command.order, false);
    x.undo();
    x.merge(fresh.concat(p), fresh[0], x.admin); // komutanliksiz: v26 kurali (satirlar), kayit uydurulmaz
    assert.equal('rowOrder' in x.it(fresh[0]), false, `${name}: komutanliksiz birlesmede kayit yok`);
    x.merge(all.filter((i) => x.it(i)), fresh[0], x.admin);
    assert.equal(rowsOf(x.it(fresh[0])), rowsOf(original), `${name}: parca parca`);
  }
});

// Gecis 4 (SPEC-v27 1.3): gecis 3'un celiski kurali kalkti. Birligin kendi satirlari birinci kattir, komutanligin kaydi ikinci kat
// olarak yalniz bosluk doldurur; boylece celisen (elle verilmis ya da gecici) sira kayda girer ama v26 kaydini hic yenmez
test('gecis 3: v26 kaydi olan komutanliga bagli kayitsiz birlik; celisen ya da uyusan sira, komutanliksiz geri birlesme birligin kendi sirasi, komutanlikla v26 kaydi', () => {
  const boss = unit('i_kom00001', { forces: [{ typeId: HQ, count: 1 }], command: { level: 'corps', order: { forces: [CC, B, A, D] } } });
  const plan = { keep: 'first', rows: [{ count: 2, mode: 'equal' }], rest: 'last', spreadKm: 1 };
  const cases = [
    // celisen: komutanliksiz birlesmeden kalan ya da elle verilmis sira (A once, kayitta B once)
    { name: 'celisen', forces: [{ typeId: A, count: 4 }, { typeId: B, count: 1 }, { typeId: D, count: 1 }], record: true },
    // uyusan: kayitla ayni sira (bilgi kaybeden parcaya v27 kaydi)
    { name: 'uyusan', forces: [{ typeId: B, count: 1 }, { typeId: A, count: 4 }, { typeId: D, count: 1 }], record: true },
  ];
  for (const c of cases) {
    const own = unit('i_bagli001', { commandId: boss.id, forces: c.forces });
    const r = splitItem(own, plan, TYPES, { around: state([boss, own]) });
    assert.equal(r.error, undefined);
    // durum yoksa (ya da bagli degilse) v27 kurali: kayit yazilir
    const loose = splitItem(own, plan, TYPES, { around: state([own]) });
    assert.equal(loose.parts.some((p) => p.rowOrder), true, `${c.name}: komutanliksiz durumda kayit`);
    // parcalar komutanliksiz geri birlesince birligin kendi sirasi (v26 ile ayni)
    const parts = receivers(r).map((x, i) => (i ? { ...normalizeItem(x), id: `i_yeni${String(i).padStart(4, '0')}` } : x));
    for (const into of parts.map((x) => x.id)) {
      for (const ask of [parts.map((x) => x.id), parts.map((x) => x.id).reverse()]) {
        const m = mergePlan(state([boss, ...parts]), ask, into, {});
        assert.equal(rowsOf(m.item), rowsOf(own), `${c.name} > ${into}`);
      }
    }
    assert.equal(r.parts.some((p) => p.rowOrder), c.record, `${c.name}: kayit`);
    // komutanlikla birlesince v26 kaydi once (v26'da da tek kayit oydu): kayittaki turler kayit sirasiyla
    const all = [boss, ...parts];
    for (const into of all.map((x) => x.id)) {
      const m = mergePlan(state(all), all.map((x) => x.id), into, {});
      const rec = boss.command.order.forces;
      const got = m.item.forces.map((f) => f.typeId).filter((k) => rec.includes(k));
      assert.deepEqual(got, rec.filter((k) => got.includes(k)), `${c.name}: komutanlikla > ${into}`);
    }
  }
  // kaynagin kendi (v27) kaydi adaya girer (satirlarla celismeyen yerde)
  const rec = unit('i_bagli002', { commandId: boss.id, forces: [{ typeId: D, count: 1 }, { typeId: A, count: 4 }], rowOrder: { forces: [D, E, A] } });
  assert.deepEqual(rec.rowOrder, { forces: [D, E, A] });
  const withRec = splitItem(rec, plan, TYPES, { around: state([boss, rec]) });
  assert.ok(withRec.parts.every((p) => p.rowOrder && JSON.stringify(p.rowOrder.forces) === JSON.stringify([D, E, A])), 'kendi kaydi');
});

test('gecis 3: v26 parcasi komutanlik olarak yeniden bolunur, sonra v26 komutanligi bolunur; v26 kaydi alttaki kayitsiz parcalar icin kalir, 0 satirlar kalir, sira v26 ile ayni', () => {
  // dogrulama capraz kosusunun ornegi (tohum 42, senaryo 585) demo turleriyle. Ayni adimlar v27'de ve 2a8b957'nin donmus kopyasinda.
  // Gecis 5: ara birlesme bagli olunan komutanligin kaydini okumaz (SPEC-v27 1.3 d); v26 de ara sirayi kendi komutanlik bolmesinde
  // command.order'a yazar, son birlesme her iki surumde ayni sonucu verir
  const out = {};
  for (const [tag, M, S] of [['v27', { mergePlan, mergedState }, { splitItem }], ['v26', { mergePlan: mergePlanV26, mergedState: mergedStateV26 }, { splitItem: splitItemV26 }]]) {
    const src = unit('i_kaynak1', { command: { level: 'corps' }, forces: [{ typeId: HQ2, count: 2 }, { typeId: SHIP, count: 940 }, { typeId: E, count: 0 },
      { typeId: CC, count: 1498 }, { typeId: HQ, count: 0 }, { typeId: A, count: 3 }, { typeId: B, count: 472 }] });
    const r = asV26(src, splitItem(src, { keep: 'command', command: { level: 'corps' }, rows: [{ count: 2, mode: 'number', value: 1 }], rest: 'main', spreadKm: 1 }, TYPES));
    let items = legacyItems(r);
    const [c, p1, p2] = items.map((x) => x.id);
    const st = () => state(items);
    const merge = (ids, into, o = {}) => { const m = M.mergePlan(st(), ids, into, o); assert.equal(m.error, undefined); items = reload(M.mergedState(st(), m).items); };
    const split = (id, plan, prefix) => {
      const it = items.find((x) => x.id === id);
      const sp = S.splitItem(it, { spreadKm: 1, ...plan }, TYPES, { around: st() });
      assert.equal(sp.error, undefined);
      const got = receivers(sp).map((x, i) => (x === sp.main ? x : { ...normalizeItem(x), id: `${prefix}${String(i).padStart(4, '0')}` }));
      items = reload([...items.filter((x) => x.id !== id), ...got]);
      return got.map((x) => x.id);
    };
    const [x1, x2] = [items.find((x) => x.id === p1).forces[0].typeId, items.find((x) => x.id === p2).forces[0].typeId];
    assert.ok(src.forces.findIndex((f) => f.typeId === x1) !== src.forces.findIndex((f) => f.typeId === x2));
    const late = src.forces.findIndex((f) => f.typeId === x1) > src.forces.findIndex((f) => f.typeId === x2) ? p1 : p2;
    merge([p1, p2], late); // komutanliksiz ara birlesme: gecici yanlis sira (iki surumde ayni)
    const mid = items.find((x) => x.id === late).forces.map((f) => f.typeId);
    const kids = split(late, { keep: 'command', command: { level: 'brigade' }, byType: true }, 'i_tur'); // parca komutanlik olur, cocuklari kayitsiz
    // yeni parcalarin v27 kaydi bolunen ogenin sirasini tasir
    for (const k of items.filter((x) => x.commandId === late && x.rowOrder)) assert.deepEqual(k.rowOrder.forces, mid.filter((t) => k.rowOrder.forces.includes(t)), `${tag}: kayit bolunen ogenin sirasiyla tutarli`);
    split(c, { keep: 'first', rows: [{ count: 3, mode: 'number', value: 3 }], rest: 'extra' }, 'i_ilk');
    assert.ok(items.find((x) => x.id === c).command.order, `${tag}: v26 kaydi bagli komutanligin altindaki kayitsiz parcalar icin kalir`);
    // komutanligin parcalari ve ara komutanlik bir cocuga, sonra kalanlar
    const rest = kids.filter((id) => id !== late);
    const tail = rest[rest.length - 1];
    merge(items.map((x) => x.id).filter((id) => id !== tail), rest[0]);
    merge(items.map((x) => x.id), tail, { dissolve: true });
    assert.equal(items.length, 1);
    const fin = items[0];
    assert.deepEqual(fin.forces.filter((f) => f.count === 0).map((f) => f.typeId), [E, HQ], `${tag}: 0 satirlar kalir`);
    assert.equal(!!(fin.rowOrder || (fin.command && fin.command.order)), false, `${tag}: artik kayit yok`);
    out[tag] = rowsOf(fin);
  }
  assert.equal(out.v27, out.v26, 'sira v26 ile ayni');
});

// ---------------------------------------------------------------- dogrulama gecis 4: iki katli sira bilgisi (SPEC-v27 1.1)

// v26 dosyasi benzetimi: 2a8b957 rowOrder yazmaz; komutanlik kaydi (command.order) 2a8b957 kuraliyla (donmus kopya) verilir. Boylece
// kurulum denetlenen agacin bolme kuralina dayanmaz (onceki agacta da ayni v26 dosyasi)
const asV26File = (x, orders = {}) => {
  for (const it of x.s.items) {
    delete it.rowOrder;
    if (it.command) { const { order: _o, ...command } = it.command; it.command = orders[it.id] ? { ...command, order: orders[it.id] } : command; } // eslint-disable-line no-unused-vars
  }
  x.reload();
};
const typesOf = (it) => (it.forces || []).map((f) => f.typeId);

// Dogrulayicinin canli yeniden uretimi (scr/repro.mjs, demo komitesi, Beyrut kiyisi): v26'da komutanlik olarak ture gore bolme,
// komutanlik ve milis parcasi T-55 parcasina, o parca unit ile %30 bolunur (bagsiz yeni parca)
async function reproV26() {
  const x = await demoScene();
  x.MG = x.act('unitType:create', { unitType: { name: 'Agir makineli', category: 'machine_gun' } }).unitType.id;
  x.MIL = x.act('unitType:create', { unitType: { name: 'Milis', category: 'militia' } }).unitType.id;
  const forces = [{ typeId: x.C, count: 1 }, { typeId: x.MG, count: 0 }, { typeId: x.MIL, count: 4000 }, { typeId: x.Z, count: 6 }];
  const U = x.unit({ layerId: x.P, geometry: x.at(35.47, 33.905), title: 'Beyrut kiyi', forces });
  x.original = x.it(U);
  const d1 = x.split(U, 1, x.admin, { keep: 'command', byType: true, command: { level: 'brigade' }, rows: undefined, rest: undefined, spreadKm: 1 });
  const part = (t) => d1.ids.find((i) => i !== U && typesOf(x.it(i)).includes(t));
  const [PA, PB, PC] = [part(x.C), part(x.MIL), part(x.Z)];
  const full = { forces: [x.C, x.MG, x.MIL, x.Z] };
  assert.deepEqual(splitOrderV26(x.original, [U, PA, PB, PC].map((i) => x.it(i)), null), full);
  asV26File(x, { [U]: full });
  x.merge([PC, U, PB], PC, x.admin); // v26: kalan komutanlik kaydi tasir (bagli obus parcasi kaliyor)
  asV26File(x, { [PC]: full });
  assert.equal(x.it(PA).commandId, PC);
  const before = x.it(PC);
  const d3 = x.split(PC, 1, x.admin, { keep: 'unit', rows: [{ count: 1, mode: 'percent', value: 30, pattern: '{ad} {n}' }], rest: 'main', command: undefined, spreadKm: 1 });
  const Q = d3.ids.find((i) => i !== PC);
  asV26File(x, { [PC]: splitOrderV26(before, [PC, Q].map((i) => x.it(i)), full) });
  assert.ok(x.it(PC).command.order && !x.it(Q).commandId, 'v26: komutanlik kaydi var, yeni parca bagsiz');
  return { x, PA, PC, Q };
}

test('gecis 4: dogrulayicinin canli ornegi (Beyrut: obus 1, makineli 0, milis 4000, T-55 6); bagsiz v26 parcasi v27de birlesir, first ile bolunur, komutanlik bir parcaya, kalanlar ona; ozgun sira', async () => {
  for (const tail of ['adim adim', 'tek seferde']) {
    const { x, PA, PC, Q } = await reproV26();
    x.merge([Q, PA], Q, x.admin);
    const d = x.split(Q, 3, x.admin, { keep: 'first', rest: 'main', command: undefined, spreadKm: 1 });
    for (const who of [x.own, x.foe]) assert.equal(JSON.stringify(x.see(who)).includes('rowOrder'), false, 'delege kaydi gormez');
    x.reload();
    let into;
    if (tail === 'adim adim') {
      const q3 = d.ids.find((i) => (x.it(i).forces || []).some((f) => f.typeId === x.C && f.count > 0));
      const [q1, q2] = d.ids.filter((i) => i !== q3);
      x.merge([q3, PC], q3, x.admin);
      x.reload();
      x.merge([q3, q1, q2], q3, x.admin);
      into = q3;
    } else {
      x.merge([...d.ids, PC], d.ids[0], x.admin);
      into = d.ids[0];
    }
    assert.deepEqual(typesOf(x.it(into)), typesOf(x.original), `${tail}: ozgun sira (obus, makineli, milis, T-55)`);
    assert.equal(rowsOf(x.it(into)), rowsOf(x.original), `${tail}: satirlar ve sayilar`);
  }
});

// Dogrulayicinin ikinci canli ornegi (scr/kalan.mjs, Beyrut kiyisi): v26'da ana ikon komutanlik olmayan first bolmesi (kayit yok)
test('gecis 4: dogrulayicinin ikinci canli ornegi (Karargah 2, Piyade 1, Obus 4, Gemi 1, T-55 1); v26 first parcasi v27de komutanlik olarak ture gore bolunur, parca parca geri; ozgun sira', async () => {
  for (const v26 of [true, false]) {
    const x = await demoScene();
    const CAR = x.act('unitType:create', { unitType: { name: 'Gemi', category: 'carrier', airWingMax: 10 } }).unitType.id;
    const forces = [{ typeId: x.H, count: 2 }, { typeId: x.T, count: 1 }, { typeId: x.C, count: 4 }, { typeId: CAR, count: 1 }, { typeId: x.Z, count: 1 }];
    const root = x.unit({ layerId: x.P, geometry: x.at(35.485, 33.905), title: 'Beyrut kiyi', forces });
    const original = x.it(root);
    const d1 = x.split(root, 2, x.admin, { keep: 'first', rows: [{ count: 2, mode: 'equal', pattern: '{ad} {n}' }, { count: 1, mode: 'equal', pattern: '{ad} {n}' }], rest: 'extra', command: undefined, spreadKm: 2 });
    const P = [root, ...d1.ids.filter((i) => i !== root)];
    if (v26) {
      asV26File(x);
      assert.ok(x.s.items.every((it) => !it.rowOrder && !(it.command && it.command.order)), 'v26 bolmesi kayit yazmaz');
    }
    const z = P.find((i) => typesOf(x.it(i)).length === 3 && typesOf(x.it(i)).includes(x.Z));
    const y = P.find((i) => i !== root && i !== z);
    const d2 = x.split(z, 1, x.admin, { keep: 'command', keepHq: true, byType: true, command: { level: 'brigade' }, rows: undefined, rest: undefined, spreadKm: 2 });
    const of = (t) => d2.ids.find((i) => i !== z && typesOf(x.it(i))[0] === t);
    const [tnk, inf, how] = [of(x.Z), of(x.T), of(x.C)];
    x.merge([tnk, inf, y], y, x.admin);
    x.reload();
    x.merge([z, y, root, how], y, x.admin);
    assert.deepEqual(typesOf(x.it(y)), typesOf(original), `${v26 ? 'v26 dosyasi' : 'v27'}: ozgun sira`);
    assert.equal(rowsOf(x.it(y)), rowsOf(original), 'sayilar tam');
  }
});

test('gecis 4: iki katli kural; birinci kat 2a8b957 ile ayni, ikinci kat yalniz bosluk doldurur, kayit uydurma sira yazmaz', () => {
  const rnd = rng(4040);
  const pool = 'abcdefghij'.split('');
  for (let t = 0; t < 30000; t++) {
    const keys = pool.slice(0, 2 + rnd(9));
    const seqs = Array.from({ length: 1 + rnd(5) }, () => shuffle(rnd, keys.filter(() => rnd(2))));
    assert.deepEqual(mergeOrder(seqs), mergeOrderV26(seqs), 'birinci kat (dongu dahil) 2a8b957 ile ayni');
    const recs = seqs.map((q) => ({ forces: q }));
    assert.deepEqual(joinOrders(recs), joinOrdersV26(recs), 'v26 kayitlarinin birlesimi ayni');
    const src = { forces: keys.filter(() => rnd(2)).map((typeId) => ({ typeId, count: rnd(3) })) };
    const rec = keys.filter(() => rnd(2)).map((typeId) => ({ forces: [{ typeId, count: 1 }] }));
    const old = rnd(2) ? { forces: shuffle(rnd, keys).slice(0, rnd(5)) } : null;
    assert.deepEqual(splitOrder(src, rec, old), splitOrderV26(src, rec, old), 'v26 bolme kaydi kosulu ayni');
    // ikinci kat birinci katin bir kisitini hic bozmaz; birinci kat dongusuzse sonuc her birinci kat dizisini tasir
    const extra = Array.from({ length: rnd(4) }, () => shuffle(rnd, keys.filter(() => rnd(2))));
    const out = mergeOrder(seqs, extra);
    assert.deepEqual([...out].sort(), [...new Set([...seqs.flat(), ...extra.flat()])].sort());
    const plain = mergeOrder(seqs);
    const acyclic = seqs.every((q) => { const sub = plain.filter((k) => q.includes(k)); return sub.every((k, i) => k === q[i]); });
    if (acyclic) for (const q of seqs) assert.deepEqual(out.filter((k) => q.includes(k)), q, 'birinci kat dizisi korunur');
    // gecis 5 (SPEC-v27 1.3 b): ikinci kat v26'nin sonucuyla tutarliysa (v26'nin sonucunu ve golge anahtarlari kapsayan bir L
    // sirasinin alt dizileri) birinci kat anahtarlarinin sirasi v26'nin sonucunun aynisidir; golge oncelikli anahtari bekletmez.
    // Birinci kat donguluyse v26'nin sonucu birinci katin bir kisitini zaten bozar; olcu dongusuz birinci katta
    if (!acyclic) continue;
    const L = [...plain];
    for (const z of ['v', 'w', 'x', 'y'].filter(() => rnd(2))) L.splice(rnd(L.length + 1), 0, z);
    const fits = Array.from({ length: 1 + rnd(3) }, () => L.filter(() => rnd(2)));
    const firstKeys = new Set(seqs.flat());
    assert.deepEqual(mergeOrder(seqs, fits).filter((k) => firstKeys.has(k)), plain, `dogru ikinci kat v26 sonucunu degistirmez ${JSON.stringify([seqs, fits])}`);
  }
  // ikinci kat celisen ciftte yok sayilir, bos yerde karar verir; oncelik birinci katin
  assert.deepEqual(mergeOrder([['H', 'O', 'U']], [['U', 'H']]), ['H', 'O', 'U']);
  assert.deepEqual(mergeOrder([['Y'], ['A', 'B']]), ['Y', 'A', 'B']);
  assert.deepEqual(mergeOrder([['Y'], ['A', 'B']], [['A', 'Y']]), ['A', 'Y', 'B']);
  // yalniz ikinci kattaki anahtar (golge) sona degil, kisitina gore; birinci katin onceligini bozmaz
  assert.deepEqual(mergeOrder([['Y'], ['A', 'B']], [['Q', 'A']]), ['Y', 'Q', 'A', 'B'], 'yalniz ikinci kattaki anahtar sona degil, kisitina gore');
  // gecis 5, dogrulama taramasindan iki ornek. Tohum 201 senaryo 3565: into [M], oteki [P]; ikinci kat [H, M] (H golge). v26: M, P
  assert.deepEqual(mergeOrder([['M'], ['P'], ['P']], [['H', 'M']]).filter((k) => k !== 'H'), ['M', 'P'], 'golge into satirini arkaya itmez');
  // tohum 341 senaryo 2880: into [I, R], oteki [L], [G]; ikinci kat [I, G, R]. v26: I, R, L, G; G one gecer, L R'nin arkasinda kalir
  assert.deepEqual(mergeOrder([['I', 'R'], ['L'], ['G']], [['K', 'I', 'G', 'R']]).filter((k) => k !== 'K'), ['I', 'G', 'R', 'L'], 'one cekilen anahtar bekleyenin yerine gecer');
  // kayit yalniz bilinen sirayi yazar: [H, O, U] satirli ogeye [H, O, M] bilgisi
  const g = graphOf([['H', 'O', 'U']], [['H', 'O', 'M']]);
  assert.equal(g.cmp('U', 'M'), false);
  assert.deepEqual(fitRecord(g, ['H', 'O', 'U'], ['H', 'O', 'U', 'M']), ['H', 'O', 'M']);
  assert.deepEqual(fitRecord(graphOf([['H', 'O', 'U']], [['H', 'O', 'M', 'U']]), ['H', 'O', 'U'], ['H', 'O', 'U', 'M']), ['H', 'O', 'M', 'U'], 'sira biliniyorsa satir anahtari girer');
  // gecis 5 (SPEC-v27 1.3 d): bolme komitedeki baska ogelerin kaydini okumaz. Bagli olunan komutanligin kaydi E ile A'nin sirasini
  // verse de kaynagin kendi bilgisi vermiyor; kayit ayni kalir: A satirli parcanin kaydi A'yi E'ye baglamaz (uydurma sira yok)
  const boss = unit('i_kom00009', { forces: [{ typeId: HQ, count: 1 }], command: { level: 'corps', order: { forces: [E, A, B] } } });
  const kid = unit('i_bagli009', { commandId: boss.id, forces: [{ typeId: A, count: 1 }, { typeId: B, count: 1 }], rowOrder: { forces: [E, B] } });
  const plan = { keep: 'first', rows: [{ count: 2, mode: 'equal' }], rest: 'last', spreadKm: 1 };
  const sp = splitItem(kid, plan, TYPES, { around: state([boss, kid]) });
  const alone = splitItem(kid, plan, TYPES, { around: state([kid]) });
  assert.equal(JSON.stringify(sp.parts.map((p) => p.rowOrder)), JSON.stringify(alone.parts.map((p) => p.rowOrder)), 'komutanligin kaydi okunmaz');
  for (const p of alone.parts) assert.deepEqual(p.rowOrder.forces, p.forces[0].typeId === A ? [E, B] : [A, E, B], 'kaynagin kendi bilgisi');
  // birlesme de okumaz: bagli olunan komutanligin kaydi [B, A] olsa da komutanliksiz birlesme v26 kurali (into satirlari once)
  const top = unit('i_kom00010', { forces: [{ typeId: HQ, count: 1 }], command: { level: 'corps', order: { forces: [B, A] } } });
  const u1 = unit('i_bagli010', { commandId: top.id, forces: [{ typeId: A, count: 4000 }] });
  const u2 = unit('i_bagli011', { commandId: top.id, forces: [{ typeId: B, count: 6 }] });
  const mg = mergePlan(state([top, u1, u2]), [u1.id, u2.id], u1.id, {});
  assert.deepEqual(mg.item.forces.map((f) => f.typeId), [A, B], 'birlesme komutanligin kaydini okumaz');
  assert.equal(rowsOf(mg.item), rowsOf(mergePlanV26(state([top, u1, u2]), [u1.id, u2.id], u1.id, {}).item), 'v26 ile ayni');
});

// Dogrulama gecis 3 raporunun ikinci yolu (scr/legc3.json senaryo 6031; eslestirilmis kosu tohum 33, ilk 3 islem v26). v26'da kaynak
// komutanlik olarak bolunur, iki parca komutanliksiz birlesir, bir parca komutanlik olarak ture gore bolunur (kisa v26 kaydi alt
// komutanlikta). v27'de alt komutanlik ve parcalar birlesir (dissolve), bir parca keepHq ile yeniden bolunur, son birlesme alt
// komutanliga. Onceki agacta (cd69fc0) kisa kayit ust kaydin onune gecip MANPADS'i ikinci siraya cikariyordu
test('gecis 4: gecis 3 raporunun ikinci yolu (senaryo 6031, Sayda kiyisi); kisa v26 kaydi ust kaydi yenmez, ozgun sira', async () => {
  const x = await demoScene();
  const T = {};
  for (const [name, category] of [['Uçaksavar', 'aa_gun'], ['F-16', 'fighter'], ['IHA', 'drone'], ['120 mm havan', 'mortar'], ['155 mm obüs', 'artillery'], ['MANPADS timi', 'manpads'], ['Karargah', 'hq']]) {
    T[name] = x.act('unitType:create', { unitType: { name, category } }).unitType.id;
  }
  const forces = [['Uçaksavar', 4], ['F-16', 1], ['IHA', 0], ['120 mm havan', 1], ['155 mm obüs', 0], ['MANPADS timi', 2], ['Karargah', 0]].map(([n, count]) => ({ typeId: T[n], count }));
  const root = x.unit({ layerId: x.P, geometry: x.at(35.376929, 33.563371), title: 'Kiyi 6031', forces });
  const original = x.it(root);
  const split = (id, plan) => x.act('unit:split', { id, expect: x.stamp(id), ...plan }).ids;
  const merge = (ids, into, dissolve = false) => x.merge(ids, into, x.admin, { dissolve });
  // v26 evresi (2a8b957 dosyasi; kayitlar donmus kopyanin kuraliyla)
  const before1 = x.it(root);
  const o1 = split(root, { keep: 'command', spreadKm: 0.5, rows: [{ count: 3, mode: 'equal', pattern: '{ad} {n}' }, { count: 1, mode: 'equal', pattern: 'Ek {n}' }], rest: 'main',
    command: { level: 'division', order: { forces: [T['F-16'], T['120 mm havan'], T['Uçaksavar'], T['MANPADS timi']] } } });
  const top = splitOrderV26(before1, [root, ...o1].map((i) => x.it(i)), null);
  asV26File(x, { [root]: top });
  merge([o1[0], o1[3], o1[2]], o1[0]);
  asV26File(x, { [root]: top });
  const before3 = x.it(o1[1]);
  const o3 = split(o1[1], { keep: 'command', spreadKm: 3, byType: true, command: { level: 'brigade' } });
  const sub = splitOrderV26(before3, [o1[1], ...o3].map((i) => x.it(i)), null);
  assert.ok(sub && sub.forces.length < top.forces.length, 'alt komutanlikta kisa v26 kaydi');
  asV26File(x, { [root]: top, [o1[1]]: sub });
  // v27 evresi
  merge([o3[1], o1[0], o1[1]], o1[1], true);
  x.reload();
  const o5 = split(o3[0], { keep: 'command', spreadKm: 12, rows: [{ count: 1, mode: 'number', value: 1, pattern: '{ad} {n}' }], rest: 'main', keepHq: true,
    command: { level: 'brigade', order: { forces: [T['Uçaksavar']] } }, rowOrder: { forces: ['sahte', T['Uçaksavar']] } });
  merge([o1[1], o5[0]], o1[1]);
  x.reload();
  merge([o3[0], root, o1[1]], o1[1]);
  assert.deepEqual(typesOf(x.it(o1[1])), typesOf(original), 'ozgun sira');
  assert.equal(rowsOf(x.it(o1[1])), rowsOf(original), 'satirlar ve sayilar');
  for (const who of [x.own, x.foe]) assert.equal(JSON.stringify(x.see(who)).includes('rowOrder'), false, 'delege kaydi gormez');
});

// Mutasyon bekcisi (gecis 4): eslestirilmis taramanin tohum 2400 senaryo 2087 ornegi (ilk bolme komutanlik, ust komutanliga bagli alt
// komutanlik ve onun birligi, ilk 4 islem 2a8b957). Fikstur 2a8b957'nin yazdigi dosyanin v27'de yuklenmis aile ogeleridir; islemler
// sunucunun kullandigi saf islevlerle aynen tekrarlanir. Birinci kat v26 kuralindan uzun tutulursa (alt komutanlik baglisi kaldikca)
// onarim satirlarinda 155 mm obus one gecer; v26 ayni dosyada ozgun sirayi verir
test('gecis 4: bekci; birinci kat v26 kuralindan uzun tutulmaz (tohum 2400 senaryo 2087, v26 dosyasi fiksturu); ozgun sira', async () => {
  const fx = JSON.parse(await (await import('node:fs/promises')).readFile(new URL('../fixtures/sira-gecis4/tohum2400-2087.json', import.meta.url), 'utf8'));
  const F = fx.original.factionId;
  const st = (items) => ({ items, unitTypes: fx.unitTypes, layers: [{ id: fx.original.layerId, visibility: { mode: 'admin' }, locked: false }],
    profiles: [{ id: 'p_adm001', role: 'admin', groupIds: [] }], groups: [], factions: [{ id: F, parties: { profiles: [], groups: [] } }] });
  let items = reload(fx.items);
  for (const op of fx.ops) {
    if (op.kind === 'unit:split') {
      const r = splitItem(items.find((x) => x.id === op.id), op.plan, fx.unitTypes, { around: st(items) });
      if (!op.out) { assert.ok(r.error, 'kayitli bolme sunucuda da reddedildi'); continue; }
      assert.equal(r.error, undefined);
      const fresh = r.parts.filter((p) => p !== r.main || r.main.id !== op.id);
      const named = fresh.map((p, k) => ({ ...p, id: op.out[k] }));
      const main = r.main.id === op.id ? r.main : null;
      items = reload([...items.filter((x) => x.id !== op.id), ...(main ? [main] : []), ...named]);
    } else {
      const m = mergePlan(st(items), op.ids, op.into, { dissolve: op.dissolve });
      assert.equal(m.error, undefined);
      items = reload(mergedState(st(items), m).items);
    }
  }
  const fin = items.find((x) => x.id === fx.original.id);
  assert.equal(rowsOf(fin), rowsOf(fx.original), 'satirlar, onarim sirasi ve sayilar');
});

// ---------------------------------------------------------------- dogrulama gecis 5: islemin bilgisi yalniz islemdeki ogelerden (SPEC-v27 1.3)

// Dogrulama gecis 4 raporunun canli yeniden uretimi (scr/canli-ust.mjs, demo komitesi, Beyrut kiyisi). v26'da bir kolordu (T-55,
// Milis) komutanlik olarak ture gore bolunur, kolordunun command.order'i [T-55, Milis]. Ayri bir "Beyrut tugayi" (Milis 4000, T-55 6)
// kolorduya baglanir ve "Ilk parca yerini alsin" ile ture gore bolunur (v26 kayit yazmaz). Iki parca ozgun ikona geri birlesince
// ozgun sira (v26 da verir); kolordunun kaydi baska bir birligin sirasidir, okunmaz. Uc turlu ornekte kolordu kaydi [obus, T-55, Milis].
// Bolme ve birlesmenin her into secimi 2a8b957'nin donmus kopyasiyla ayni sonucu verir
test('gecis 5: dogrulayicinin canli ornegi (Beyrut kolordusu ve ayri tugay); ust komutanligin baska birlige ait kaydi okunmaz, v26 ile ayni', async () => {
  for (const three of [false, true]) {
    const x = await demoScene();
    const MIL = x.act('unitType:create', { unitType: { name: 'Milis', category: 'militia' } }).unitType.id;
    const ART = x.act('unitType:create', { unitType: { name: '155 mm obus', category: 'artillery' } }).unitType.id;
    const orig = [{ typeId: MIL, count: 4000 }, { typeId: x.Z, count: 6 }, ...(three ? [{ typeId: ART, count: 3 }] : [])];
    const K = x.unit({ layerId: x.P, geometry: x.at(35.52, 33.905), title: 'Kolordu', forces: [...orig].reverse().map((f) => ({ typeId: f.typeId, count: 25 })) });
    x.act('command:create', { itemId: K, level: 'corps' });
    const before = x.it(K);
    const dk = x.split(K, 1, x.admin, { keep: 'command', byType: true, command: { level: 'corps' }, rows: undefined, rest: undefined, spreadKm: 2 });
    const order = splitOrderV26(before, [K, ...dk.ids.filter((i) => i !== K)].map((i) => x.it(i)), null);
    assert.deepEqual(order.forces, [...orig].reverse().map((f) => f.typeId), 'v26: kolordu kaydi ters sirada');
    asV26File(x, { [K]: order });
    const X = x.unit({ layerId: x.P, geometry: x.at(35.47, 33.905), title: 'Beyrut tugayi', forces: orig });
    x.act('command:assign', { ids: [X], commandId: K });
    const original = x.it(X);
    const d = x.split(X, 1, x.admin, { keep: 'first', byType: true, command: undefined, rows: undefined, rest: undefined, spreadKm: 1 });
    asV26File(x, { [K]: order });
    assert.ok(d.ids.every((i) => x.it(i).commandId === K && !x.it(i).rowOrder), 'v26: parcalar kolorduya bagli, kayit yok');
    // her into: v27 sonucu 2a8b957 sonucuyla ayni; ozgun ikona geri birlesince ozgun sira
    for (const into of d.ids) {
      const v26 = mergePlanV26(x.s, d.ids, into, {});
      x.merge(d.ids, into, x.admin);
      assert.equal(rowsOf(x.it(into)), rowsOf(v26.item), `${three ? 'uc' : 'iki'} tur, into ${into === X ? 'ozgun ikon' : 'parca'}: v26 ile ayni`);
      if (into === X) assert.deepEqual(typesOf(x.it(X)), typesOf(original), `${three ? 'uc' : 'iki'} tur: ozgun ikona geri ozgun sira`);
      x.undo();
    }
  }
});

// Birinci kat (command.order) kosul ve anahtarlarda 2a8b957'nin aynisidir; v26 bilgisinin (kaynagin satirlari ve eski kaydi, birlesen v26
// kayitlari) belirledigi her cift 2a8b957 ile ayni sirada, ikinci kat yalniz v26'nin bilgisiz biraktigi cifti belirler ve yeni anahtar
// eklemez. Tohum 224 senaryo 3116 (gecis 5 taramasi): komutanlik bolmesinde kaynagin rowOrder'indaki bir hava araci command.order'a
// giriyor, sonraki birlesmede birinci kat olarak satirlarin dogru sirasini yeniyordu. Tohum 8005 senaryo 1530 (v27'nin kendi verisi):
// v26'nin bilgisiz biraktigi cifti v27 kaydi belirlemezse onarim satirlari bozuluyordu. Rastgele kaynak ve ogeler v27 kayitlariyla
test('gecis 5: birinci kat; command.order kosul ve anahtarlarda 2a8b957 ile ayni, v26 bilgisinin belirledigi her cift ayni, bosluk ikinci katla', () => {
  const rnd = rng(5050);
  const keys = [A, B, CC, HQ, D, E, HQ2];
  const pickKeys = () => shuffle(rnd, keys).filter(() => rnd(2));
  const wing = () => shuffle(rnd, [JET, HELI, UAV]).filter(() => rnd(2));
  const rec = () => ({ forces: pickKeys(), embarked: { [SHIP]: wing() } });
  const lists = (o) => [...ARRAYS.map((k) => [k, (o && o[k]) || []]), ...Object.entries((o && o.embarked) || {}).map(([sh, q]) => [`w:${sh}`, q])];
  // a, v27 kaydi; b, v26 kaydi; seqsOf(etiket): v26'nin o dizideki bilgisi. Ayni anahtarlar, v26'nin bildigi her cift ayni sirada
  const same = (a, b, seqsOf, tag) => {
    assert.equal(!a, !b, `${tag}: kayit var/yok ayni`);
    if (!a) return 0;
    const la = Object.fromEntries(lists(a));
    const lb = lists(b);
    assert.deepEqual(Object.keys(la).sort(), lb.map((x) => x[0]).sort(), `${tag}: diziler`);
    let gaps = 0;
    for (const [k, q] of lb) {
      assert.deepEqual([...la[k]].sort(), [...q].sort(), `${tag} ${k}: anahtarlar`);
      // v26 bilgisi celisiyorsa (dongu) v26'nin cozumu birinci katin tek sirasidir: v27 kaydi v26 ile ayni
      const plainK = mergeOrderV26(seqsOf(k));
      const cyclic = seqsOf(k).some((sq) => { const sub = plainK.filter((x) => sq.includes(x)); return sub.some((x, i) => x !== [...new Set(sq)][i]); });
      if (cyclic) { assert.deepEqual(la[k], q, `${tag} ${k}: celiskide v26 ile ayni`); continue; }
      const g = graphOf(seqsOf(k));
      for (let i = 0; i < q.length; i++) for (let j = i + 1; j < q.length; j++) {
        if (g.cmp(q[i], q[j])) assert.ok(la[k].indexOf(q[i]) < la[k].indexOf(q[j]), `${tag} ${k}: v26 bildigi cift ${JSON.stringify([q, la[k], seqsOf(k)])}`);
        else if (la[k].indexOf(q[i]) > la[k].indexOf(q[j])) gaps++;
      }
    }
    return gaps;
  };
  const keyed = (rows) => (rows || []).map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId));
  const wingsOf = (it) => Object.fromEntries((it.forces || []).filter((f) => Array.isArray(f.embarked)).map((f) => [f.typeId, f.embarked.map((e) => e.typeId)]));
  const seqOf = (it, k) => (k.startsWith('w:') ? wingsOf(it)[k.slice(2)] || [] : keyed(it[k]));
  const recOf = (o, k) => (!o ? [] : k.startsWith('w:') ? ((o.embarked || {})[k.slice(2)] || []) : o[k] || []);
  let splits = 0; let merges = 0; let filled = 0; let cmdMerges = 0;
  for (let t = 0; t < 3000; t++) {
    const src = randomSource(rnd, !!rnd(2), { command: { level: 'corps', ...(rnd(2) ? { order: rec() } : {}) }, rowOrder: rec() });
    const plan = randomPlan(rnd, KEEPS[rnd(3)]);
    const a = splitItem(src, plan, TYPES);
    const b = splitItemV26(src, plan, TYPES);
    assert.equal(!!a.error, !!b.error);
    if (a.error) continue;
    splits++;
    assert.equal(!!a.main.command, !!b.main.command);
    if (a.main.command) filled += same(a.main.command.order, b.main.command.order, (k) => [seqOf(src, k), recOf(src.command.order, k)], `bolme ${t}`);
    // birlesme: alicilarin bir kismi komutanlik (v26 kaydiyla), hepsi v27 kaydiyla; rastgele alt kume, rastgele into
    const all = receivers(a).map((x, i) => ({ ...normalizeItem(x), id: `i_alici${String(i).padStart(3, '0')}` }));
    if (all.length < 2) continue;
    for (const it of all.slice(1)) if (!rnd(3)) it.command = { level: 'brigade', order: rec() };
    for (const it of all) if (it.command && rnd(2)) it.command = { ...it.command, order: rec() };
    const ids = shuffle(rnd, all.map((x) => x.id)).slice(0, 2 + rnd(all.length - 1));
    const into = ids[rnd(ids.length)];
    const m = mergePlan(state(all), ids, into, {});
    const n = mergePlanV26(state(all.map((x) => { const { rowOrder: _r, ...y } = x; return y; })), ids, into, {}); // eslint-disable-line no-unused-vars
    assert.equal(!!m.error, !!n.error);
    if (m.error) continue;
    merges++;
    assert.equal(!!m.item.command, !!n.item.command);
    if (!m.item.command) continue;
    const firsts = [into, ...ids.filter((x) => x !== into)].map((id) => all.find((x) => x.id === id)).filter((x) => x.command && x.command.order).map((x) => x.command.order);
    if (firsts.length > 1) cmdMerges++;
    filled += same(m.item.command.order, n.item.command.order, (k) => firsts.map((o) => recOf(o, k)), `birlesme ${t}`);
  }
  assert.ok(splits > 1500 && merges > 800 && cmdMerges > 100 && filled > 50, JSON.stringify({ splits, merges, cmdMerges, filled }));
});

// Gecis 5 bekcileri: eslestirilmis taramanin iki ornegi (fiksturler 2a8b957'nin yazdigi dosyanin v27'de yuklenmis aile ogeleri, ustleri
// ve baglilaridir; islemler sunucunun kullandigi saf islevlerle aynen tekrarlanir). Iki ornekte de 2a8b957 ayni dosyada ozgun sirayi
// verir; v27 de vermeli. Tohum 341 senaryo 2880: ikinci kat bir anahtari one cekince aradaki baska anahtar (Leopard) one atlamamali.
// Tohum 224 senaryo 3116: komutanlik bolmesinin command.order'i kaynagin rowOrder'indaki bir hava aracini almamali
test('gecis 5: bekci; tohum 341 senaryo 2880 ve tohum 224 senaryo 3116 (v26 dosyasi fiksturleri); ozgun sira', async () => {
  const fs = await import('node:fs/promises');
  for (const name of ['tohum341-2880.json', 'tohum224-3116.json']) {
    const fx = JSON.parse(await fs.readFile(new URL(`../fixtures/sira-gecis5/${name}`, import.meta.url), 'utf8'));
    const F = fx.original.factionId;
    const st = (items) => ({ items, unitTypes: fx.unitTypes, layers: [{ id: fx.original.layerId, visibility: { mode: 'admin' }, locked: false }],
      profiles: [{ id: 'p_adm001', role: 'admin', groupIds: [] }], groups: [], factions: [{ id: F, parties: { profiles: [], groups: [] } }] });
    let items = reload(fx.items);
    let last = null;
    for (const op of fx.ops) {
      if (op.kind === 'unit:split') {
        const r = splitItem(items.find((x) => x.id === op.id), op.plan, fx.unitTypes, { around: st(items) });
        if (!op.out) { assert.ok(r.error, `${name}: kayitli bolme sunucuda da reddedildi`); continue; }
        assert.equal(r.error, undefined, name);
        const fresh = r.parts.filter((p) => p !== r.main || r.main.id !== op.id);
        const named = fresh.map((p, k) => ({ ...p, id: op.out[k] }));
        const main = r.main.id === op.id ? r.main : null;
        items = reload([...items.filter((x) => x.id !== op.id), ...(main ? [main] : []), ...named]);
      } else {
        const m = mergePlan(st(items), op.ids, op.into, { dissolve: op.dissolve });
        assert.equal(m.error, undefined, name);
        items = reload(mergedState(st(items), m).items);
        last = op.into;
      }
    }
    const fin = items.find((x) => x.id === last);
    const want = (k) => (fx.original[k] || []).map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId));
    const got = (k) => (fin[k] || []).map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId));
    for (const k of ARRAYS) assert.deepEqual(got(k), want(k).filter((x) => got(k).includes(x)), `${name}: ${k} ozgun sirada`);
    const wings = (it) => Object.fromEntries((it.forces || []).filter((f) => f.embarked).map((f) => [f.typeId, f.embarked.map((e) => e.typeId)]));
    const [wa, wb] = [wings(fin), wings(fx.original)];
    for (const ship of Object.keys(wa)) assert.deepEqual(wa[ship], (wb[ship] || []).filter((x) => wa[ship].includes(x)), `${name}: hava grubu ozgun sirada`);
  }
});

// v27'nin kendi verisinde birinci katin boslugu (tohum 8005 senaryo 1530, gecis 5 taramasi): komutanligin v26 kaydi onarim
// satirlarindan [A|01-15, D|03-01]'i bilir, satirlari [A|01-15, HQ]'dir; HQ ile D'nin sirasini v26 bilgisi belirlemez, kaynagin
// rowOrder'i belirler ([A, D, HQ]). Bolmede command.order bu boslugu ikinci katla doldurmazsa (v26 gibi HQ once) son birlesmede
// birinci kat olarak dogru sirayi yener
test('gecis 5: v27 verisi; birinci kat kaydinin bosluguna ikinci kat karar verir (tohum 8005 senaryo 1530 benzetimi), ozgun sira', () => {
  const boss = unit('i_kom00020', { forces: [{ typeId: HQ, count: 1 }], command: { level: 'corps' } });
  const rec = { repairs: [`${A}|2026-01-15`, `${D}|2026-03-01`, HQ] };
  const src = unit('i_kaynak20', { commandId: boss.id, command: { level: 'brigade', order: { repairs: [`${A}|2026-01-15`, `${D}|2026-03-01`] } }, rowOrder: rec,
    forces: [{ typeId: B, count: 4 }, { typeId: CC, count: 2 }], repairs: [{ typeId: A, count: 2, readyOn: '2026-01-15' }, { typeId: HQ, count: 1 }] });
  const kid = unit('i_bagli020', { commandId: src.id, rowOrder: rec, forces: [{ typeId: CC, count: 1 }], repairs: [{ typeId: D, count: 1, readyOn: '2026-03-01' }] });
  const want = rec.repairs;
  const sp = splitItem(src, { keep: 'first', rows: [{ count: 2, mode: 'equal' }], rest: 'last', spreadKm: 1 }, TYPES, { around: state([boss, src, kid]) });
  assert.equal(sp.error, undefined);
  assert.deepEqual(sp.main.command.order.repairs, want, 'command.order boslugu rowOrder ile dolar');
  const items = [boss, kid, ...receivers(sp).map((x, i) => (x.id ? x : { ...normalizeItem(x), id: `i_yeni${String(i).padStart(4, '0')}` }))];
  for (const into of items.filter((x) => x.id !== boss.id).map((x) => x.id)) {
    const ids = items.filter((x) => x.id !== boss.id).map((x) => x.id);
    const m = mergePlan(state(items), ids, into, {});
    assert.equal(m.error, undefined);
    assert.deepEqual(m.item.repairs.map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId)), want, `into ${into}: onarim satirlari ozgun sirada`);
  }
});

// Ayni kural birlesmede: iki komutanligin v26 kayitlari [A, D] ve [A, B] D ile B'nin sirasini belirlemez; birlesen ogelerin rowOrder'i
// belirler ([A, B, D]). Kalan komutanligin command.order'i bu boslugu ikinci katla doldurmazsa (v26 gibi D once) sonraki birlesmede
// birinci kat olarak dogru sirayi yener
test('gecis 5: v27 verisi; birlesmede birinci kat kaydinin bosluguna ikinci kat karar verir, yeni anahtar eklenmez, ozgun sira', () => {
  const rec = { forces: [A, B, D] };
  const boss = unit('i_kom00030', { forces: [{ typeId: HQ, count: 1 }], command: { level: 'corps' } });
  const c1 = unit('i_kom00031', { commandId: boss.id, command: { level: 'brigade', order: { forces: [A, D] } }, rowOrder: rec, forces: [{ typeId: A, count: 1 }] });
  const c2 = unit('i_kom00032', { commandId: boss.id, command: { level: 'brigade', order: { forces: [A, B] } }, rowOrder: { forces: [A, B, D, E] }, forces: [{ typeId: A, count: 2 }] });
  const u1 = unit('i_bagli031', { commandId: c1.id, rowOrder: rec, forces: [{ typeId: D, count: 3 }] });
  const u2 = unit('i_bagli032', { commandId: c2.id, rowOrder: rec, forces: [{ typeId: B, count: 2 }] });
  let items = [boss, c1, c2, u1, u2];
  const m1 = mergePlan(state(items), [c1.id, c2.id], c1.id, {});
  assert.equal(m1.error, undefined);
  assert.deepEqual(m1.item.command.order.forces, [A, B, D], 'bosluk rowOrder ile dolar; rowOrder\'daki E kayda girmez');
  assert.equal(rowsOf(m1.item), rowsOf(mergePlanV26(state(items), [c1.id, c2.id], c1.id, {}).item), 'satirlar v26 ile ayni');
  items = mergedState(state(items), m1).items;
  for (const into of [u1.id, u2.id, c1.id]) {
    const m = mergePlan(state(items), [u2.id, u1.id, c1.id], into, {});
    assert.equal(m.error, undefined);
    assert.deepEqual(m.item.forces.map((f) => f.typeId), [A, B, D], `into ${into}: ozgun sira`);
  }
});
