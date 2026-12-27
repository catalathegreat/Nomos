// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 3: bol + geri birlestir satir sirasi.
// Sayilar oyun puanidir. Bolunup geri birlestirilen birligin forces, repairs, recovering ve embarked dizileri ozgun sirayla,
// bayt bayt ayni doner; butun into secenekleri ve keep kipleri icin (rastgele denetleyici).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergePlan, mergedState } from '../../shared/units-merge.js';
import { splitItem } from '../../shared/units-split.js';
import { normalizeItem } from '../../shared/schema.js';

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
  id, type: 'marker', layerId: 'l_aaaaaa', title: id, factionId: 'f_aaaaaa', geometry: { type: 'Point', coordinates: [35, 33] }, createdAt: 1000,
  forces: [{ typeId: A, count: 100 }], ...extra,
});
const ARRAYS = ['forces', 'repairs', 'recovering'];
const rowsOf = (it) => JSON.stringify(ARRAYS.map((k) => (it[k] === undefined ? null : it[k])));

// Bolme sonucunu kimlikli alicilara cevirir: [ana ikon (varsa), ...parcalar]
function receivers(r) {
  const parts = r.parts.map((p, i) => (p.id ? p : { ...p, id: `i_parca${String(i).padStart(3, '0')}` }));
  return r.main.id === parts[0].id ? parts : [r.main, ...parts];
}

// ---------------------------------------------------------------- dogrulama-sayi-1 Dusuk 1, birebir

test('3.1: piyade 10000, tank 300, karargah 1, topcu 0; keepHq ile 5 esit parca, her into ile geri birlestir ozgun sira', () => {
  const src = unit('i_kaynak1', { forces: [{ typeId: A, count: 10000 }, { typeId: B, count: 300 }, { typeId: HQ, count: 1 }, { typeId: CC, count: 0 }] });
  const r = splitItem(src, { rows: [{ count: 5, mode: 'equal' }], rest: 'main', keep: 'command', keepHq: true, command: { level: 'division' }, spreadKm: 1 }, TYPES);
  assert.equal(r.error, undefined);
  const all = receivers(r);
  for (const into of all.map((x) => x.id)) {
    const back = mergePlan(state(all), all.map((x) => x.id), into, { dissolve: true });
    assert.equal(back.error, undefined);
    assert.equal(JSON.stringify(back.item.forces), JSON.stringify(src.forces), `into ${into}`);
    assert.equal('command' in back.item, false, `into ${into}: komutanlik kalkar`);
  }
});

// ---------------------------------------------------------------- rastgele denetleyici

function rng(seed) {
  let s = seed >>> 0;
  return (n) => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) % n; };
}
const shuffle = (rnd, a) => { const out = [...a]; for (let i = out.length - 1; i > 0; i--) { const j = rnd(i + 1); [out[i], out[j]] = [out[j], out[i]]; } return out; };
const DATES = ['2026-02-03', '2026-03-01', '2026-01-15'];

// Rastgele kaynak: karisik sira, 0 satirlar, kucuk ve buyuk sayilar, karargah, gemi ve hava grubu (0 satirlariyla), onarim, iyilesen
function randomSource(rnd, extra = {}) {
  const forces = [];
  for (const id of shuffle(rnd, [A, B, CC, HQ, D, E, HQ2, SHIP, SHIP2])) {
    if (!rnd(3)) continue;
    const small = !rnd(3);
    const count = !rnd(6) ? 0 : small ? 1 + rnd(4) : 1 + rnd(3000);
    const row = { typeId: id, count };
    if ((id === SHIP || id === SHIP2) && count > 0 && rnd(4)) {
      row.embarked = shuffle(rnd, [JET, HELI, UAV]).filter(() => rnd(3)).map((typeId) => ({ typeId, count: rnd(4) ? rnd(count * 8 + 1) : 0 }));
    }
    forces.push(row);
  }
  if (!forces.some((x) => x.count > 0)) forces.push({ typeId: A, count: 1 + rnd(500) });
  const dated = () => shuffle(rnd, [A, B, CC, HQ, D]).filter(() => !rnd(3))
    .flatMap((typeId) => (rnd(2) ? [{ typeId, count: 1 + rnd(30) }] : []).concat(rnd(2) ? [{ typeId, count: 1 + rnd(9), readyOn: DATES[rnd(3)] }] : []));
  return unit('i_kaynak1', { forces, repairs: shuffle(rnd, dated()), recovering: shuffle(rnd, dated()), ...extra });
}

function randomPlan(rnd, keep) {
  const rows = [];
  const n = 1 + rnd(3);
  for (let i = 0; i < n; i++) {
    const mode = ['equal', 'number', 'percent'][rnd(3)];
    rows.push({ count: 1 + rnd(5), mode, ...(mode === 'number' ? { value: 1 + rnd(400) } : mode === 'percent' ? { value: 5 + rnd(20) } : {}) });
  }
  return { rows, rest: ['main', 'last', 'extra'][rnd(3)], keep, keepHq: keep === 'command' && !!rnd(2), command: { level: 'army' }, spreadKm: 1 };
}

// Birlesmeyi birkac parti halinde yapar (rastgele alt kumeler, rastgele into); son parti kalanlarin hepsi
function mergeBack(rnd, all, batches, dissolve = true) {
  let st = state(all);
  let left = all.map((x) => x.id);
  for (let b = 1; b < batches && left.length > 2; b++) {
    const pick = shuffle(rnd, left).slice(0, 2 + rnd(left.length - 2));
    const plan = mergePlan(st, pick, pick[rnd(pick.length)], { dissolve });
    if (plan.error) return { error: plan.error };
    st = mergedState(st, plan);
    left = left.filter((id) => !plan.gone.includes(id));
  }
  const into = left[rnd(left.length)];
  const plan = mergePlan(st, left, into, { dissolve });
  return plan.error ? { error: plan.error } : { item: plan.item, into };
}

const KEEPS = ['command', 'unit', 'first'];

// Kayit yokken ortak sira ozgun sirayi belirliyor mu: her dizide ardisik her iki anahtar en az bir alicida birlikte (kenar), 0 satirlar
// into'da. Bu durumda kural ozgun sirayi verir (SPEC-v26 3.5)
function determined(src, all, into) {
  const keys = (rows) => (rows || []).map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId));
  const chained = (seq, seqs) => seq.every((k, i) => i === 0 || seqs.some((q) => q.includes(seq[i - 1]) && q.includes(k)));
  for (const k of ['forces', 'repairs', 'recovering']) if (!chained(keys(src[k]), all.map((x) => keys(x[k])))) return false;
  for (const row of src.forces || []) {
    if (!row.embarked) continue;
    const wings = all.flatMap((x) => (x.forces || []).filter((y) => y.typeId === row.typeId && y.count > 0 && y.embarked).map((y) => keys(y.embarked)));
    if (!chained(keys(row.embarked), wings)) return false;
  }
  return !(src.forces || []).some((x) => x.count === 0) || into === src.id;
}

test('3.2: rastgele; bol + geri birlestir (tek ya da parca parca, rastgele into) forces, repairs, recovering, embarked dizilerini ozgun sirayla verir', (t) => {
  const rnd = rng(26);
  let ok = 0;
  const fails = [];
  const seen = { command: 0, unit: 0, first: 0, keepHq: 0, batches: 0, recorded: 0, plain: 0, plainExact: 0 };
  for (let k = 0; k < 9000; k++) {
    const keep = KEEPS[k % 3];
    // unit ve first'te kaynagin kimligini tasiyan oge yalniz kaynak zaten komutanliksa komutanliktir (kayit oraya yazilir); yarisi oyle
    const withCommand = keep === 'command' ? !rnd(3) : !!rnd(2);
    const src = randomSource(rnd, withCommand ? { command: { level: 'corps' } } : {});
    const plan = randomPlan(rnd, keep);
    const r = splitItem(src, plan, TYPES);
    if (r.error) continue;
    const all = receivers(r);
    if (all.length < 2) continue;
    const holder = keep === 'command' || withCommand;
    // parca parca birlestirme komutanligin bagli birlikleriyle (keep 'command'); unit ve first'te parcalar kaynaga bagli degil, tek seferde
    const batches = keep === 'command' ? 1 + rnd(3) : 1;
    const back = mergeBack(rnd, all, batches, !src.command); // kaynak komutanliksa komutanlik kalir (dissolve kapali)
    if (back.error) continue;
    const exact = rowsOf(back.item) === rowsOf(src);
    if (!holder) {
      // kayit yok (kaynak komutanlik degil): kural ozgun sirayi belirleyen her durumda ozgun sira
      seen.plain++;
      if (exact) seen.plainExact++;
      if (!exact && determined(src, all, back.into)) fails.push(`#${k} ${keep} kayitsiz into ${back.into}\n  ${rowsOf(src)}\n  ${rowsOf(back.item)}`);
      continue;
    }
    ok++;
    seen[keep]++;
    if (plan.keepHq) seen.keepHq++;
    if (batches > 1) seen.batches++;
    if (all.some((x) => x.command && x.command.order)) seen.recorded++;
    if (!exact) fails.push(`#${k} ${keep} into ${back.into}\n  ${rowsOf(src)}\n  ${rowsOf(back.item)}`);
    if (keep === 'command' && !src.command) assert.equal('command' in back.item, false, `#${k}: dissolve komutanligi kaldirir`);
    else {
      const { order: _o, ...command } = all.find((x) => x.id === src.id).command; // eslint-disable-line no-unused-vars
      assert.equal(JSON.stringify(back.item.command), JSON.stringify(command), `#${k}: kayit kalkar, komutanlik kalir`);
    }
  }
  t.diagnostic(`gidis-donus ${JSON.stringify({ ok, ...seen })}`);
  assert.equal(fails.length, 0, `${fails.length} / ${ok}\n${fails.slice(0, 3).join('\n')}`);
  for (const k of KEEPS) assert.ok(seen[k] > 150, `${k} ${seen[k]}`);
  assert.ok(ok > 3000 && seen.keepHq > 300 && seen.batches > 400 && seen.recorded > 1500 && seen.plain > 1000, JSON.stringify({ ok, ...seen }));
});

test('3.2: buyuk sayili gercekci bolmelerde kayitsiz unit ve first de ozgun sirayi verir', (t) => {
  const rnd = rng(62);
  let n = 0;
  let exact = 0;
  for (let k = 0; k < 3000; k++) {
    const keep = ['unit', 'first'][k % 2];
    const forces = shuffle(rnd, [A, B, CC, D, E, SHIP]).filter(() => rnd(4)).map((typeId) => ({ typeId, count: 300 + rnd(5000),
      ...(typeId === SHIP ? { embarked: shuffle(rnd, [JET, HELI, UAV]).map((x) => ({ typeId: x, count: 300 + rnd(1000) })) } : {}) }));
    if (forces.length < 2) continue;
    const src = unit('i_kaynak1', { forces, repairs: shuffle(rnd, [A, B, CC]).map((typeId) => ({ typeId, count: 50 + rnd(200) })) });
    const r = splitItem(src, { rows: [{ count: 2 + rnd(8), mode: 'equal' }], rest: keep === 'first' ? 'last' : 'main', keep, spreadKm: 1, ...(keep === 'unit' ? { rows: [{ count: 2 + rnd(8), mode: 'number', value: 100 }] } : {}) }, TYPES);
    if (r.error) continue;
    const all = receivers(r);
    const back = mergePlan(state(all), all.map((x) => x.id), all[rnd(all.length)].id, { dissolve: true });
    if (back.error) continue;
    n++;
    if (rowsOf(back.item) === rowsOf(src)) exact++;
  }
  t.diagnostic(`gercekci kayitsiz ${exact} / ${n}`);
  assert.ok(n > 2000, `${n}`);
  assert.equal(exact, n);
});

// ---------------------------------------------------------------- kayit ne zaman yazilir

test('3.3: kayit yalniz bir parca bilgi kaybediyorsa yazilir; tek tur ya da her parcada butun satirlar varsa yazilmaz', () => {
  const plan = (extra = {}) => ({ rows: [{ count: 4, mode: 'equal' }], rest: 'main', keep: 'command', command: { level: 'army' }, spreadKm: 1, ...extra });
  const one = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 1000 }] }), plan(), TYPES);
  assert.deepEqual(one.main.command, { level: 'army' });
  const full = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: B, count: 800 }] }), plan(), TYPES);
  assert.deepEqual(full.main.command, { level: 'army' }, 'her parca [A, B]');
  const hq = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: HQ, count: 1 }] }), plan({ keepHq: true }), TYPES);
  assert.deepEqual(hq.main.command, { level: 'army', order: { forces: [A, HQ] } }, 'karargah ana ikonda kalir');
  const zero = splitItem(unit('i_kaynak1', { forces: [{ typeId: CC, count: 0 }, { typeId: A, count: 9000 }] }), plan(), TYPES);
  assert.deepEqual(zero.main.command.order, { forces: [CC, A] }, '0 satir ana ikonda kalir');
  const rep = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 4 }], repairs: [{ typeId: B, count: 3 }, { typeId: A, count: 1 }] }), plan(), TYPES);
  assert.deepEqual(rep.main.command.order, { repairs: [B, A] }, 'tek onarim satiri bir parcaya gider');
  const wing = splitItem(unit('i_kaynak1', { forces: [{ typeId: SHIP, count: 4, embarked: [{ typeId: HELI, count: 1 }, { typeId: JET, count: 4 }] }] }), plan(), TYPES);
  assert.deepEqual(wing.main.command.order, { embarked: { [SHIP]: [HELI, JET] } });
  // istekteki kayit okunmaz; unit ve first'te komutanlik degilse kayit yok (ust duzey alan yazilmaz)
  const forged = splitItem(unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: B, count: 800 }] }), plan({ command: { level: 'army', order: { forces: [B, A] } } }), TYPES);
  assert.deepEqual(forged.main.command, { level: 'army' });
  const src = unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: HQ, count: 1 }] });
  for (const keep of ['unit', 'first']) {
    const r = splitItem(src, { rows: [{ count: 2, mode: 'number', value: 1 }], rest: keep === 'first' ? 'last' : 'main', keep, spreadKm: 1 }, TYPES);
    assert.equal(r.error, undefined);
    for (const it of [r.main, ...r.parts]) assert.deepEqual(Object.keys(it).filter((x) => x === 'command' || x === 'order'), [], keep);
  }
  const cmdSrc = unit('i_kaynak1', { forces: [{ typeId: A, count: 9000 }, { typeId: HQ, count: 1 }], command: { level: 'corps' } });
  const u = splitItem(cmdSrc, { rows: [{ count: 2, mode: 'number', value: 1 }], rest: 'main', keep: 'unit', spreadKm: 1 }, TYPES);
  assert.deepEqual(u.main.command, { level: 'corps', order: { forces: [A, HQ] } }, 'unit: kaynak komutanliksa kayit onda');
});

test('3.3: kalan komutanlikta kayit; dogrudan bagli birligi kalmayinca kalkar, yeni bolme eski kayitla birlesir', () => {
  const src = unit('i_kaynak1', { forces: [{ typeId: A, count: 10000 }, { typeId: B, count: 300 }, { typeId: HQ, count: 1 }, { typeId: CC, count: 0 }], command: { level: 'army' } });
  const r = splitItem(src, { rows: [{ count: 5, mode: 'equal' }], rest: 'main', keep: 'command', keepHq: true, spreadKm: 1 }, TYPES);
  const all = receivers(r);
  const order = { forces: [A, B, HQ, CC] };
  assert.deepEqual(r.main.command, { level: 'army', order });
  const half = mergePlan(state(all), all.slice(0, 3).map((x) => x.id), r.main.id, { dissolve: true });
  assert.deepEqual(half.item.command, { level: 'army', order }, 'bagli parca kaldi');
  assert.equal(JSON.stringify(half.item.forces), JSON.stringify([{ typeId: A, count: 4000 }, { typeId: B, count: 120 }, { typeId: HQ, count: 1 }, { typeId: CC, count: 0 }]));
  const st = mergedState(state(all), half);
  const again = splitItem(st.items[0], { rows: [{ count: 2, mode: 'equal' }], rest: 'main', keep: 'command', spreadKm: 1 }, TYPES);
  assert.deepEqual(again.main.command.order, order, 'yeni bolme: kaynak sirasi + eski kayit');
  const rest = mergePlan(st, st.items.map((x) => x.id), all[4].id, {});
  assert.equal(JSON.stringify(rest.item.forces), JSON.stringify(src.forces));
  assert.deepEqual(rest.item.command, { level: 'army' }, 'bagli birlik kalmadi: kayit kalkar, komutanlik ilk hali');
  const gone = mergePlan(state(all), all.map((x) => x.id), r.main.id, { dissolve: true });
  assert.equal('command' in gone.item, false, 'dissolve: komutanlik kayitla birlikte kalkar');
});

// ---------------------------------------------------------------- genel birlesme kurali

test('3.4: kayit yoksa ortak sira; into sirasi hic bozulmaz, siralar celismiyorsa herkesinki korunur, celiskide into kazanir', () => {
  const rnd = rng(4);
  const keys = (rows) => (rows || []).map((x) => (x.readyOn ? `${x.typeId}|${x.readyOn}` : x.typeId));
  const sub = (seq, of) => seq.filter((k) => of.includes(k));
  let checked = 0;
  for (let k = 0; k < 2000; k++) {
    const n = 2 + rnd(4);
    const items = Array.from({ length: n }, () => randomSource(rnd)).map((it, i) => ({ ...it, id: `i_genel${String(i).padStart(3, '0')}` }));
    const ids = items.map((x) => x.id);
    const into = ids[rnd(n)];
    const plan = mergePlan(state(items), ids, into);
    if (plan.error) continue;
    checked++;
    const target = items.find((x) => x.id === into);
    const others = items.filter((x) => x.id !== into);
    for (const key of ['forces', 'repairs', 'recovering']) {
      const got = keys(plan.item[key]);
      assert.deepEqual(sub(keys(target[key]), got), sub(got, keys(target[key])), `#${k} ${key}: into sirasi`);
    }
  }
  assert.ok(checked > 900, `${checked}`);
  // siralar celismiyorsa (hepsi tek bir siranin alt dizisi) her ogenin kendi sirasi sonucta korunur
  checked = 0;
  for (let k = 0; k < 2000; k++) {
    const global = shuffle(rnd, [A, B, CC, HQ, D, E, HQ2]);
    const items = Array.from({ length: 2 + rnd(4) }, (_, i) => unit(`i_tutarl${String(i).padStart(2, '0')}`, {
      forces: global.filter(() => rnd(2)).map((typeId) => ({ typeId, count: 1 + rnd(50) })),
    })).filter((it) => (it.forces || []).length);
    if (items.length < 2) continue;
    const plan = mergePlan(state(items), items.map((x) => x.id), items[rnd(items.length)].id);
    if (plan.error) continue;
    checked++;
    const got = keys(plan.item.forces);
    for (const it of items) assert.deepEqual(keys(it.forces), got.filter((x) => keys(it.forces).includes(x)), `#${k} ${it.id}`);
  }
  assert.ok(checked > 1500, `${checked}`);
  // v25 ornegi aynen: into [B 0, A 5] + [A 7, C 2, karargah 0] -> [B 0, A 12, C 2]
  const st = state([unit('i_birbir1', { forces: [{ typeId: B, count: 0 }, { typeId: A, count: 5 }] }), unit('i_ikiiki1', { forces: [{ typeId: A, count: 7 }, { typeId: CC, count: 2 }, { typeId: HQ, count: 0 }] })]);
  assert.deepEqual(mergePlan(st, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item.forces, [{ typeId: B, count: 0 }, { typeId: A, count: 12 }, { typeId: CC, count: 2 }]);
  // degisen: otekinin yeni satiri kendi sirasindaki yere girer (v25'te sona eklenirdi)
  const mixed = state([unit('i_birbir1', { forces: [{ typeId: A, count: 5 }, { typeId: B, count: 1 }] }), unit('i_ikiiki1', { forces: [{ typeId: D, count: 2 }, { typeId: A, count: 7 }] })]);
  assert.deepEqual(mergePlan(mixed, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item.forces, [{ typeId: D, count: 2 }, { typeId: A, count: 12 }, { typeId: B, count: 1 }]);
  // celiski: into [A, B] + [B, A] -> into'nunki
  const cross = state([unit('i_birbir1', { forces: [{ typeId: A, count: 5 }, { typeId: B, count: 1 }] }), unit('i_ikiiki1', { forces: [{ typeId: B, count: 2 }, { typeId: A, count: 7 }] })]);
  assert.deepEqual(mergePlan(cross, ['i_birbir1', 'i_ikiiki1'], 'i_birbir1').item.forces, [{ typeId: A, count: 12 }, { typeId: B, count: 3 }]);
  assert.deepEqual(mergePlan(cross, ['i_birbir1', 'i_ikiiki1'], 'i_ikiiki1').item.forces, [{ typeId: B, count: 3 }, { typeId: A, count: 12 }]);
});

// ---------------------------------------------------------------- veri: normalize, eski dosya

test('3.5: command.order normalize; gecersiz atilir, alan yoksa eski oge bayt bayt ayni', () => {
  const old = unit('i_eskiogx1', { command: { level: 'custom', levelText: 'Cephe' }, forces: [{ typeId: A, count: 3 }], updatedAt: 1000 });
  const bytes = (x) => JSON.stringify({ ...x, updatedAt: 0 });
  assert.equal(bytes(normalizeItem(JSON.parse(JSON.stringify(old)))), bytes(old));
  assert.equal(JSON.stringify(old.command), '{"level":"custom","levelText":"Cephe"}');
  const order = { forces: [A, HQ], repairs: [`${B}|2026-02-03`, B], recovering: [A], embarked: { [SHIP]: [HELI, JET] } };
  const it = unit('i_kayitli1', { command: { level: 'army', order } });
  assert.deepEqual(it.command, { level: 'army', order });
  assert.equal(bytes(normalizeItem(JSON.parse(JSON.stringify(it)))), bytes(it), 'kayitli oge de kararli');
  const bad = unit('i_kayitli2', { command: { level: 'army', order: { forces: [A, 'x', 3, A, B], repairs: 'x', recovering: [], embarked: { [SHIP]: [JET, '<b>'], 'yanlis anahtar': [JET], [HELI]: [] }, extra: [A] } } });
  assert.deepEqual(bad.command, { level: 'army', order: { forces: [A, B], embarked: { [SHIP]: [JET] } } });
  assert.deepEqual(unit('i_kayitli3', { command: { level: 'army', order: { forces: [] } } }).command, { level: 'army' });
  assert.deepEqual(unit('i_kayitli4', { command: { level: 'army', order: [A] } }).command, { level: 'army' });
  const long = unit('i_kayitli5', { command: { level: 'army', order: { forces: Array.from({ length: 200 }, (_, i) => `unt_k${String(i).padStart(6, '0')}`) } } });
  assert.equal(long.command.order.forces.length, 120);
});

// ---------------------------------------------------------------- sunucu: islem, delege, geri al, sablon, proje, kopya

test('3.6: sunucu; bolme kaydi yazar, delegeye hic gitmez, geri birlestir ozgun sira; geri al ve ileri al; yeniden yukleme', async () => {
  const { realScene } = await import('../yardimcilar/v25-gerial-gercek-ortak.js');
  const x = realScene();
  const H = x.act('unitType:create', { unitType: { name: 'Karargah', category: 'hq' } }).unitType.id;
  const C = x.act('unitType:create', { unitType: { name: 'Topcu', category: 'artillery' } }).unitType.id;
  const forces = [{ typeId: x.T, count: 10000 }, { typeId: x.Z, count: 300 }, { typeId: H, count: 1 }, { typeId: C, count: 0 }];
  const id = x.unit({ layerId: x.P, title: '1. Tumen', forces });
  const plain = x.cmd({ layerId: x.P }); // kayitsiz komutanlik (eski bicim)
  const original = JSON.stringify(x.it(id));
  const sp = x.split(id, 5, x.admin, { keepHq: true });
  const record = { forces: [x.T, x.Z, H, C] };
  assert.deepEqual(x.it(id).command, { level: 'division', order: record });
  for (const p of [x.own, x.foe]) {
    const view = x.see(p);
    assert.ok(view.items.length >= 6, 'birlikler gorunur (herkese acik katman)');
    for (const it of view.items) assert.equal('command' in it, false);
    for (const c of view.commands || []) assert.deepEqual(Object.keys(c).sort(), ['id', 'level', 'parent', 'units']);
    assert.equal(JSON.stringify(view).includes(JSON.stringify(record.forces)), false, 'kayit delege gorunumunde yok');
  }
  assert.ok((x.see(x.own).commands || []).some((c) => c.id === id), 'kendi tarafi komutanligi gorur, kaydi gormez');
  // seviye degisir (komutanlik penceresi ve oge yamasi): kayit kalir, istekteki kayit okunmaz
  x.act('command:create', { itemId: id, level: 'corps' });
  assert.deepEqual(x.it(id).command, { level: 'corps', order: record });
  x.act('item:update', { id, patch: { command: { level: 'division', order: { forces: [C, H] } } } });
  assert.deepEqual(x.it(id).command, { level: 'division', order: record });
  x.act('item:update', { id: plain, patch: { command: { level: 'corps', order: { forces: [C, H] } } } });
  assert.deepEqual(x.it(plain).command, { level: 'corps' }, 'kayitsiz komutanliga yamayla kayit yazilmaz');
  // geri birlestir: her into ozgun sira
  const ids = [id, ...sp.ids];
  x.merge(ids, sp.ids[2], x.admin, { dissolve: true });
  assert.equal(JSON.stringify(x.it(sp.ids[2]).forces), JSON.stringify(forces));
  assert.equal('command' in x.it(sp.ids[2]), false);
  const merged = JSON.stringify(x.s.items);
  x.undo();
  assert.deepEqual(x.it(id).command, { level: 'division', order: record }, 'geri al kaydi getirir');
  x.redo();
  assert.equal(JSON.stringify(x.s.items.map((it) => ({ ...it, updatedAt: 0 }))), JSON.stringify(JSON.parse(merged).map((it) => ({ ...it, updatedAt: 0 }))));
  x.undo();
  x.undo();
  x.undo();
  x.undo();
  x.undo();
  assert.equal(JSON.stringify(x.it(id)), original, 'bolme geri alinir: oge bayt bayt ilk hali');
  // yeniden yukleme: kayitli ve kayitsiz komutanlik bayt bayt ayni
  x.redo();
  const live = JSON.stringify(x.s.items);
  x.reload();
  assert.equal(JSON.stringify(x.s.items), live);
});

test('3.7: sablon, proje disa/ice aktarma ve kopyala/yapistir kaydi tasir; geri birlestir oralarda da ozgun sira', async () => {
  const { realScene } = await import('../yardimcilar/v25-gerial-gercek-ortak.js');
  const { templateFromSession, sessionFromTemplate } = await import('../../server/template.js');
  const { sessionFromProject, PROJECT_FORMAT, PROJECT_VERSION } = await import('../../server/routes.js');
  const { makeProfile } = await import('../../server/ops.js');
  const x = realScene();
  const H = x.act('unitType:create', { unitType: { name: 'Karargah', category: 'hq' } }).unitType.id;
  const forces = [{ typeId: H, count: 2 }, { typeId: x.T, count: 9000 }, { typeId: x.Z, count: 0 }];
  const id = x.unit({ forces });
  const sp = x.split(id, 3, x.admin, { keepHq: true });
  const ids = [id, ...sp.ids];
  const record = { forces: [H, x.T, x.Z] };
  const back = (s, list, into) => {
    const plan = mergePlan(s, list, into, { dissolve: true });
    assert.equal(plan.error, undefined, JSON.stringify(plan.error));
    return plan.item;
  };
  // sablon
  const { doc } = templateFromSession(x.s);
  assert.deepEqual(doc.items.find((it) => it.id === id).command, { level: 'division', order: record });
  const fromTpl = sessionFromTemplate(JSON.parse(JSON.stringify(doc)), { name: 'Yeni', admin: makeProfile({ username: 'yeni', role: 'admin', passHash: 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB' }) });
  assert.equal(JSON.stringify(back(fromTpl, ids, sp.ids[0]).forces), JSON.stringify(forces));
  // proje
  const project = JSON.parse(JSON.stringify({ format: PROJECT_FORMAT, version: PROJECT_VERSION, ...x.s }));
  const fromFile = sessionFromProject(project);
  assert.deepEqual(fromFile.items.find((it) => it.id === id).command, { level: 'division', order: record });
  assert.equal(JSON.stringify(back(fromFile, ids, id).forces), JSON.stringify(forces));
  // kopyala / yapistir (ayni komite, bag kopyaya)
  const strip = (it) => { const { id: _i, createdBy: _c, createdAt: _a, updatedAt: _u, ...rest } = it; return rest; }; // eslint-disable-line no-unused-vars
  const copied = x.act('items:createMany', { items: ids.map((i) => strip(x.it(i))), copyOf: ids, copySid: x.s.id }).ids;
  assert.deepEqual(x.it(copied[0]).command, { level: 'division', order: record });
  assert.ok(copied.slice(1).every((c) => x.it(c).commandId === copied[0]));
  assert.equal(JSON.stringify(back(x.s, copied, copied[2]).forces), JSON.stringify(forces));
});
