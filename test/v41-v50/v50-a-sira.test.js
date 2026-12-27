// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v50 kol A, renk geri almanin sirasi: iki ya da uc masa hamlelerini hangi
// sirayla geri alirsa alsin baslangictaki renkler doner; hicbir oge ne kendisinin ne tarafinin daha once tasimadigi bir rengi alir.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyOp, makeProfile, newSessionData, upgradeSession } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { unitStamp } from '../../shared/units-split.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { completeItem, cutItem, packRows, unpackRows } from '../../server/undo-pack.js';
import { partyStyle } from '../../shared/party.js';
import { PLAIN_STYLE } from '../../shared/party-paint.js';

const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const [BLUE, RED, NEW, CYAN, GREEN, PINK] = ['#2563eb', '#dc2626', '#7c3aed', '#0891b2', '#16a34a', '#db2777'];
const [PUB, ADM] = [{ mode: 'public' }, { mode: 'admin' }];
const J = (x) => JSON.parse(JSON.stringify(x));

function table(colors, { desks = 2, limits = {}, extra = 0 } = {}) {
  const heads = Array.from({ length: desks + extra }, (_, i) => makeProfile({ username: `masa${i}`, displayName: `Masa ${i}`, role: 'admin', passHash: HASH }));
  const w = { s: newSessionData({ name: 'Sira', admin: heads[0] }), file: '', now: Date.now() };
  w.s.profiles = heads;
  let history = createHistory(limits);
  w.desks = heads.map((head, i) => {
    const tab = `sekmeAnahtari_v50s${i}`;
    const me = () => w.s.profiles.find((p) => p.id === head.id);
    const go = (kind) => { // realtime.js gibi: geri ve ileri alma da kayda ugrar
      const before = captureHistory(w.s, captureState(w.s));
      const res = applyOp(w.s, me(), { kind }, { history: history.forTab(w.s, me(), tab) });
      history.record(w.s, { profile: me(), tab, op: { kind }, res, before, now: w.now });
      return res.data.history;
    };
    return {
      act(kind, payload = {}) {
        const before = captureHistory(w.s, captureState(w.s));
        const op = { kind, ...J(payload) };
        const res = applyOp(w.s, me(), op, {});
        history.record(w.s, { profile: me(), tab, op, res, before, now: (w.now += 5000) });
        return res;
      },
      undo: () => go('history:undo'),
      redo: () => go('history:redo'),
      left: () => history.info(w.s, me(), tab),
    };
  });
  // old: dosyayi onceki surum yazmis gibi (renk baglari yok). late: dosya acilista kilitli, ilk kayitta okunur
  w.restart = ({ old = false, late = false } = {}) => {
    const out = history.dump(w.s);
    if (out) w.file = out.text;
    w.s = upgradeSession(J(w.s), () => {});
    const doc = () => {
      const d = w.file ? JSON.parse(w.file) : null;
      if (old && d) { delete d.ink; for (const q of d.queues) for (const st of [...q.undo, ...q.redo]) { delete st.ink; delete st.vers; } }
      return d;
    };
    history = createHistory({ ...limits, load: (id, again) => { if (late && !again) throw new Error('kilitli'); return doc(); }, log: () => {}, retryMs: [1e8] });
  };
  w.layer = w.desks[0].act('layer:create', { layer: { name: 'Acik', visibility: PUB } }).data.layer.id;
  w.party = (color, desk = w.desks[0], name = 'Taraf') => desk.act('party:create', { name: `${name} ${w.s.factions.length}`, color, account: null, faction: {} }).data.faction.id;
  w.parties = colors.map((c) => w.party(c));
  const make = (desk, item) => desk.act('item:create', { item: { layerId: w.layer, visibility: PUB, ...item } }).data.item.id;
  w.arrow = (color, desk = w.desks[0]) => make(desk, { type: 'arrow', title: 'ok', geometry: { type: 'LineString', coordinates: [[30, 40], [32, 41]] }, style: partyStyle(color) });
  w.icon = (factionId, color, desk = w.desks[0]) => make(desk, { type: 'marker', title: 'ikon', factionId, geometry: { type: 'Point', coordinates: [30, 40] }, icon: { key: 'zm:infantry', color } });
  w.land = (code, color, desk = w.desks[0]) => desk.act('country:update', { code, patch: { style: { ...PLAIN_STYLE, ...partyStyle(color), fillOpacity: 0.4 }, visibility: PUB } });
  w.recolor = (id, color, desk) => desk.act('party:update', { factionId: id, patch: { color } });
  w.item = (id) => w.s.items.find((i) => i.id === id) || w.s.countries[id];
  w.col = (id) => { const x = w.item(id); return x && (x.type === 'marker' ? x.icon : x.style).color; };
  w.cols = (...ids) => ids.map(w.col);
  w.tone = (id) => w.s.factions.find((f) => f.id === id)?.color;
  return w;
}
const clean = (h) => { assert.deepEqual(h.skipped, []); assert.ok(h.applied > 0); };

test('iki masa birer rengi geri alir: bosalan renge oteki taraf gectiyse de iki sirada baslangic doner', () => {
  for (const turn of [[0, 1], [1, 0]]) for (const restart of [false, true]) {
    const w = table([RED, BLUE]); // Guney once, Kuzey sonra
    const [south, north] = w.parties;
    const mine = [w.arrow(BLUE), w.icon(north, BLUE), 'SYR', 'TUR-2289'];
    const foe = [w.arrow(RED), w.icon(south, RED), 'GRC'];
    for (const code of mine.slice(2)) w.land(code, BLUE);
    w.land('GRC', RED);
    w.recolor(north, NEW, w.desks[0]);
    w.recolor(south, BLUE, w.desks[1]);
    for (const i of turn) { if (restart) w.restart(); clean(w.desks[i].undo()); }
    assert.deepEqual([w.tone(north), ...w.cols(...mine), w.tone(south), ...w.cols(...foe)], [...Array(5).fill(BLUE), ...Array(4).fill(RED)]);
    for (const i of [...turn].reverse()) { if (restart) w.restart(); clean(w.desks[i].redo()); }
    assert.deepEqual([w.tone(north), ...w.cols(...mine), w.tone(south), ...w.cols(...foe)], [...Array(5).fill(NEW), ...Array(4).fill(BLUE)]);
  }
});

test('iki taraf bir an ayni renkteyken ilkinin geri almasi otekinin ogelerine dokunmaz, oteki masa da geri alir', () => {
  for (const turn of [[0, 1], [1, 0]]) for (const restart of [false, true]) {
    const w = table([BLUE, RED]);
    const [a, b] = w.parties;
    const mine = Array.from({ length: 22 }, () => w.arrow(BLUE));
    const foe = [...Array.from({ length: 22 }, () => w.arrow(RED)), 'GRC'];
    w.land('GRC', RED);
    w.recolor(a, NEW, w.desks[0]);
    w.recolor(b, NEW, w.desks[1]);
    const loose = w.arrow(NEW, w.desks[1]); // iki taraf da mor: kimin oldugu belirsiz, kimseyle gitmez
    w.desks[1].undo();
    w.desks[1].redo();
    for (const i of turn) {
      if (restart) w.restart();
      clean(w.desks[i].undo());
      if (i === turn[0] && i === 0) assert.deepEqual([w.col(foe[0]), w.col('GRC'), w.col(loose)], [NEW, NEW, NEW]);
      if (i === 1) clean(w.desks[1].undo());
    }
    assert.deepEqual([...new Set(w.cols(...mine))], [BLUE]);
    assert.deepEqual([...new Set(w.cols(...foe))], [RED]);
    assert.deepEqual([w.tone(a), w.tone(b), w.col(loose)], [BLUE, RED, undefined]);
  }
});

test('arada ayni renkle kurulan tarafin oku o tarafta kalir; taraf silinse de', () => {
  for (const gone of [false, true]) {
    const w = table([BLUE]);
    const x = w.arrow(BLUE);
    w.recolor(w.parties[0], NEW, w.desks[0]);
    const other = w.party(NEW, w.desks[1]);
    const y = w.arrow(NEW, w.desks[1]);
    if (gone) w.desks[1].act('faction:delete', { id: other });
    clean(w.desks[0].undo());
    assert.deepEqual(w.cols(x, y), [BLUE, NEW]);
  }
});

test('el degistiren, yeniden boyanan ve silinen oge: renk once ya da sonra donse de baslangic rengi gelir', () => {
  const moves = {
    boya: (w, x) => w.desks[1].act('item:update', { id: x.arrow, patch: { style: partyStyle(RED) } }),
    desen: (w, x) => w.desks[1].act('item:update', { id: x.arrow, patch: { style: { pattern: 'hatch' } } }),
    sil: (w, x) => w.desks[1].act('items:delete', { ids: [x.arrow, x.icon] }),
    ver: (w, x) => w.desks[1].act('item:update', { id: x.icon, patch: { factionId: w.parties[1], icon: { color: w.tone(w.parties[1]) } } }),
    verAyni: (w, x) => { w.recolor(w.parties[1], NEW, w.desks[1]); w.desks[1].act('item:update', { id: x.icon, patch: { factionId: w.parties[1] } }); },
  };
  for (const [name, move] of Object.entries(moves)) for (const turn of [[0, 1], [1, 0]]) for (const packMin of [1, 20]) {
    const w = table([BLUE, RED], { limits: { packMin } });
    const x = { arrow: w.arrow(BLUE), icon: w.icon(w.parties[0], BLUE) };
    const n = w.desks[1].left().undo;
    w.recolor(w.parties[0], NEW, w.desks[0]);
    move(w, x);
    for (const i of turn) {
      w.restart();
      if (i === 0) w.desks[0].undo();
      else while (w.desks[1].left().undo > n) assert.ok(w.desks[1].undo().applied > 0, name);
    }
    assert.deepEqual([w.tone(w.parties[0]), w.tone(w.parties[1]), ...w.cols(x.arrow, x.icon)], [BLUE, RED, BLUE, BLUE], `${name} ${turn} ${packMin}`);
  }
});

test('yirmiden cok ogeyi gizleyen, kalinlastiran, boyayan adim: arada renk degisip sunucu acilinca da geri alinir', () => {
  const bulk = { gizle: { visibility: ADM }, kalin: { style: { weight: 7 } }, boya: { style: partyStyle(BLUE) } };
  for (const [name, patch] of Object.entries(bulk)) for (const extra of [false, true]) for (const back of [false, true]) {
    const w = table([RED, BLUE]);
    const was = name === 'boya' ? RED : BLUE;
    const ids = Array.from({ length: 25 }, () => w.arrow(was));
    const first = J(ids.map(w.item));
    w.desks[1].act('items:bulkUpdate', { ids, patch });
    w.recolor(w.parties[1], NEW, w.desks[0]);
    if (extra) w.desks[0].act('item:update', { id: ids[0], patch: { title: 'Yeni ad' } });
    w.restart();
    if (back) { if (extra) w.desks[0].undo(); clean(w.desks[0].undo()); w.restart(); }
    clean(w.desks[1].undo());
    assert.deepEqual([...new Set(w.cols(...ids))], [name === 'boya' || back ? was : NEW], name);
    const bare = (x) => ({ vis: x.visibility.mode, weight: x.style.weight });
    assert.deepEqual(ids.map(w.item).map(bare), first.map(bare), name);
  }
});

test('arada ayni renkli tarafa verilen ikon: cok ikonlu adimda ve yeniden acilistan sonra da o tarafta kalir', () => {
  for (const restart of [false, true]) {
    const w = table([BLUE, RED]);
    const [a, b] = w.parties;
    const ids = Array.from({ length: 40 }, () => w.icon(a, BLUE));
    w.recolor(a, NEW, w.desks[0]);
    w.recolor(b, NEW, w.desks[1]);
    w.desks[1].act('item:update', { id: ids[0], patch: { factionId: b } });
    if (restart) w.restart();
    const h = w.desks[0].undo();
    assert.deepEqual([w.col(ids[0]), w.col(ids[1]), h.skippedCount, h.skipped[0].why], [NEW, BLUE, 1, 'changed']);
    if (restart) w.restart();
    clean(w.desks[1].undo());
    assert.deepEqual([w.item(ids[0]).factionId, w.col(ids[0])], [a, BLUE]);
  }
});

test('v49 surumunun yazdigi cok ogeli adim aynen okunur; yeni adim arada boyanan ogeyi tanir', () => {
  const b = { id: 'i_1', type: 'arrow', title: 'ok', status: 'active', style: { paletteId: '', color: BLUE, pattern: 'solid', border: '', weight: 3 }, updatedAt: 1 };
  const a = { ...b, style: { ...b.style, weight: 7 }, updatedAt: 2 };
  // v49 kodunun ciktisi
  const saved = { coll: '#items', ids: ['i_1'], at: { k: 0 }, rest: ['+jKLWy4dOPqJ'], own: ['L5u8YI5HUlOx'], cols: [{ p: ['title'], b: { k: 'ok' }, same: true },
    { p: ['style', 'weight'], b: { k: 3 }, a: { k: 7 } }, { p: ['updatedAt'], b: { k: 1 }, a: { k: 2 } }] };
  const row = (t) => unpackRows(J(t))[0];
  const fresh = packRows([{ at: 0, id: 'i_1', cut: cutItem(b, a, []) }])[0];
  for (const t of [saved, fresh]) {
    const e = row(t);
    assert.equal(completeItem(e, a, []), '');
    assert.deepEqual([e.before, e.after], [b, a]);
    assert.equal(completeItem(row(t), { ...a, status: 'hidden' }, []), 'rest'); // baska alan degismis: adimin alani doner
  }
  const dyed = { ...a, style: { ...a.style, color: NEW } };
  const e = row(fresh);
  assert.deepEqual([completeItem(e, dyed, []), e.after.style.color], ['', BLUE]);
  assert.equal(completeItem(row(saved), dyed, []), 'own'); // eski satir rengi bilmez: eskisi gibi atlanir
});

test('tek masa hepsini geri alip yinelerse her adimda onceki hal aynen gelir: renkten sonra cizilen, konan, boyanan ve verilen de', () => {
  for (const restart of [false, true]) for (const packMin of [1, 20]) {
    const w = table([BLUE, RED], { limits: { packMin } });
    const [a, b] = w.parties;
    const d = w.desks[0];
    const x = { arrow: w.arrow(RED), icon: w.icon(b, RED), old: w.arrow(BLUE) };
    w.land('SYR', RED);
    const ids = [...Object.values(x), 'SYR'];
    const hexes = () => [w.tone(a), ...w.cols(...ids)];
    const moves = [
      () => w.recolor(a, NEW, d),
      () => ids.push(w.arrow(NEW)),
      () => ids.push(w.icon(a, NEW)),
      () => d.act('item:update', { id: x.arrow, patch: { style: partyStyle(NEW) } }),
      () => d.act('item:update', { id: x.icon, patch: { factionId: a, icon: { color: NEW } } }),
      () => w.land('SYR', NEW),
      () => d.act('items:delete', { ids: [ids[4], x.old] }),
      () => w.recolor(a, CYAN, d),
    ];
    const seen = [hexes()];
    for (const move of moves) { move(); seen.push(hexes()); }
    const same = (k) => assert.deepEqual(hexes(), [seen[k][0], ...ids.map((_, i) => seen[k][i + 1])], `${restart} ${packMin} ${k}`);
    for (let k = moves.length - 1; k >= 0; k--) { if (restart) w.restart(); clean(d.undo()); same(k); }
    for (let k = 1; k <= moves.length; k++) { if (restart) w.restart(); clean(d.redo()); same(k); }
    assert.deepEqual(hexes(), [CYAN, CYAN, CYAN, undefined, CYAN, undefined, CYAN]);
  }
});

test('oteki masanin yapip geri aldigi renk yinelemeyi degistirmez: butun ogeler yine tarafla gider', () => {
  for (const restart of [false, true]) for (const first of [false, true]) {
    const w = table([BLUE, RED]);
    const ids = [w.arrow(BLUE), w.icon(w.parties[0], BLUE), 'SYR', 'TUR-2289'];
    for (const code of ids.slice(2)) w.land(code, BLUE);
    const pair = (color) => { w.recolor(w.parties[0], color, w.desks[1]); clean(w.desks[1].undo()); };
    if (first) pair(CYAN);
    w.recolor(w.parties[0], NEW, w.desks[0]);
    clean(w.desks[0].undo());
    pair(GREEN);
    if (restart) w.restart();
    clean(w.desks[0].redo());
    assert.deepEqual([w.tone(w.parties[0]), ...w.cols(...ids)], Array(5).fill(NEW));
    clean(w.desks[0].undo());
    assert.deepEqual([w.tone(w.parties[0]), ...w.cols(...ids)], Array(5).fill(BLUE));
  }
});

test('oteki masanin gecmisindeki renk, ilk masanin geri al ve yinele ciftinden sonra da dogru doner', () => {
  const w = table([BLUE, RED]);
  const x = w.arrow(GREEN);
  w.recolor(w.parties[1], NEW, w.desks[0]);
  w.desks[1].act('item:update', { id: x, patch: { style: partyStyle(NEW) } });
  w.desks[1].act('item:update', { id: x, patch: { style: partyStyle(BLUE) } });
  clean(w.desks[0].undo());
  clean(w.desks[0].redo());
  clean(w.desks[1].undo());
  assert.equal(w.col(x), NEW);
  clean(w.desks[0].undo());
  assert.equal(w.col(x), RED);
  clean(w.desks[1].undo());
  assert.equal(w.col(x), GREEN);
});

test('onceki surumun yazdigi gecmis: renk geri alininca yalniz adimin boyadiklari doner, oteki masa takilmadan geri alir', () => {
  const w = table([BLUE, RED]);
  const mine = [w.arrow(BLUE), w.icon(w.parties[0], BLUE), 'SYR'];
  w.land('SYR', BLUE);
  const hand = w.arrow(NEW);
  w.desks[1].act('item:update', { id: mine[0], patch: { style: { weight: 7 } } });
  const made = w.arrow(BLUE, w.desks[1]);
  w.recolor(w.parties[0], NEW, w.desks[0]);
  w.restart({ old: true });
  clean(w.desks[0].undo());
  assert.deepEqual([w.tone(w.parties[0]), ...w.cols(...mine, made, hand)], [...Array(5).fill(BLUE), NEW]);
  clean(w.desks[0].redo());
  assert.deepEqual([w.tone(w.parties[0]), ...w.cols(...mine, made, hand)], Array(6).fill(NEW));
  clean(w.desks[0].undo());
  clean(w.desks[1].undo());
  clean(w.desks[1].undo());
  assert.deepEqual([w.col(made), w.item(mine[0]).style.weight === 7], [undefined, false]);
});

test('gecmis dosyasi gec okunursa o ana kadarki renk adimlari kayitlilarin ustune biner: hepsi sirasiyla geri alinir', () => {
  const w = table([BLUE, RED]);
  const x = w.arrow(BLUE);
  w.recolor(w.parties[0], NEW, w.desks[0]);
  const y = w.arrow(NEW, w.desks[1]);
  w.restart({ late: true });
  w.recolor(w.parties[0], CYAN, w.desks[0]);
  const z = w.arrow(CYAN, w.desks[1]);
  assert.deepEqual(w.cols(x, y, z), [CYAN, CYAN, CYAN]);
  w.restart(); // kayit sirasinda dosya acildi
  clean(w.desks[0].undo());
  assert.deepEqual(w.cols(x, y, z), [NEW, NEW, NEW]);
  clean(w.desks[0].undo());
  assert.deepEqual(w.cols(x, y, z), [BLUE, BLUE, BLUE]);
  for (let k = 0; k < 2; k++) clean(w.desks[1].undo());
  assert.deepEqual(w.cols(x, y, z), [BLUE, undefined, undefined]);
});

test('rengi faction:update ile degisen taraf: geri alininca taraf ve arada cizilen doner, o an boyanmayan kalir', () => {
  const w = table([BLUE, RED]);
  const x = w.arrow(BLUE);
  w.desks[0].act('faction:update', { id: w.parties[0], patch: { color: NEW } });
  const y = w.arrow(NEW, w.desks[1]);
  assert.deepEqual(w.cols(x, y), [BLUE, NEW]);
  clean(w.desks[0].undo());
  assert.deepEqual([w.tone(w.parties[0]), ...w.cols(x, y)], [BLUE, BLUE, BLUE]);
  clean(w.desks[0].redo());
  assert.deepEqual([w.tone(w.parties[0]), ...w.cols(x, y)], [NEW, BLUE, NEW]);
});

// Panel her ayarda butun stili, rengiyle birlikte gonderir (public/js/panels/inspector.js sendItemStyle, sendIcon, sendCountryStyle)
const panel = (w, desk, id, part) => {
  const x = w.item(id);
  if (id.startsWith('i_')) return desk.act('item:update', { id, patch: x.type === 'marker' ? { icon: { ...x.icon, ...part } } : { style: { ...x.style, ...part } } });
  return desk.act('country:update', { code: id, patch: { style: { ...x.style, ...part } } });
};

test('yalniz kalinlik, opaklik ya da boyut degisirse boyama sayilmaz: elle secilmis renk oteki masa taraf rengini geri alinca kalir', () => {
  for (const restart of [false, true]) for (const gone of [false, true]) {
    const w = table([BLUE, NEW]);
    const [north, south] = w.parties;
    if (!gone) w.recolor(south, RED, w.desks[0]);
    const ids = [w.arrow(NEW), w.icon(north, NEW), 'SYR'];
    w.land('SYR', NEW);
    if (gone) w.desks[0].act('faction:delete', { id: south }); // silinen tarafin haritada kalanlari
    w.recolor(north, NEW, w.desks[0]);
    ids.forEach((id, i) => panel(w, w.desks[1], id, [{ weight: 9 }, { size: 60 }, { fillOpacity: 0.6 }][i]));
    if (restart) w.restart();
    clean(w.desks[0].undo());
    assert.deepEqual([w.tone(north), ...w.cols(...ids)], [BLUE, NEW, NEW, NEW]);
    clean(w.desks[0].redo());
    for (let k = 0; k < 3; k++) clean(w.desks[1].undo());
    clean(w.desks[0].undo());
    assert.deepEqual([w.tone(north), ...w.cols(...ids)], [BLUE, NEW, NEW, NEW]);
  }
});

test('iki taraf bir an ayni renkteyken yalniz kalinligi degisen cizim, adimin boyadigi olarak kalir: geri alma onu atlamaz', () => {
  for (const restart of [false, true]) {
    const w = table([BLUE, RED]);
    const ids = [w.arrow(BLUE), w.icon(w.parties[0], BLUE), 'SYR'];
    w.land('SYR', BLUE);
    w.recolor(w.parties[0], NEW, w.desks[0]);
    w.recolor(w.parties[1], NEW, w.desks[1]);
    ids.forEach((id, i) => panel(w, w.desks[1], id, [{ weight: 9 }, { size: 60 }, { opacity: 0.5 }][i]));
    if (restart) w.restart();
    clean(w.desks[0].undo());
    assert.deepEqual([w.tone(w.parties[0]), w.tone(w.parties[1]), ...w.cols(...ids)], [BLUE, NEW, BLUE, BLUE, BLUE]);
  }
});

test('yanlis cipe basip hemen geri donen cizim boyanmis sayilmaz: tarafiyla birlikte eski renge doner', () => {
  for (const restart of [false, true]) {
    const w = table([BLUE, RED, GREEN]);
    const ids = [w.arrow(BLUE), 'SYR'];
    w.land('SYR', BLUE);
    w.recolor(w.parties[0], RED, w.desks[0]); // Kirmiziyi artik iki taraf tasiyor
    for (const id of ids) {
      panel(w, w.desks[1], id, partyStyle(GREEN));
      w.now -= 4500; // yarim saniye sonra: tek adimda birlesir
      panel(w, w.desks[1], id, partyStyle(RED));
    }
    if (restart) w.restart();
    clean(w.desks[0].undo());
    assert.deepEqual([w.tone(w.parties[0]), ...w.cols(...ids)], [BLUE, BLUE, BLUE]);
    clean(w.desks[0].redo());
    assert.deepEqual([w.tone(w.parties[0]), ...w.cols(...ids)], [RED, RED, RED]);
  }
});

const [GREY, OWN] = ['#64748b', '#11aa77']; // Tarafsiz cipi; hicbir tarafin olmayan ozel renk
test('tarafsiz cipine ya da ozel renge basip hemen geri donen kayit da boyanmis sayilmaz: iki masada da, tek masada da', () => {
  for (const restart of [false, true]) for (const away of [GREY, OWN]) for (const who of [0, 1]) for (const hand of [false, true]) {
    const w = table([BLUE, RED]);
    const [north, south] = w.parties;
    const was = hand ? NEW : BLUE; // hand: mor elle secilmis, Kuzey sonra mora gecer
    const ids = [w.arrow(was), w.icon(north, was), 'SYR'];
    w.land('SYR', was);
    w.recolor(north, NEW, w.desks[0]);
    if (!hand) w.recolor(south, NEW, w.desks[1]); // moru artik iki taraf tasiyor
    const d = w.desks[who];
    const n = d.left().undo;
    for (const id of ids) for (const [k, color] of [away, OWN, NEW].entries()) { // ucu de yarim saniye arayla: tek adim
      if (k) w.now -= 4500;
      panel(w, d, id, { color });
    }
    assert.equal(d.left().undo, n); // basladigi renge donen adim sirada kalmaz
    if (restart) w.restart();
    clean(w.desks[0].undo());
    assert.deepEqual([w.tone(north), ...w.cols(...ids)], [BLUE, was, was, was], `${restart} ${away} ${who} ${hand}`);
    clean(w.desks[0].redo());
    assert.deepEqual([w.tone(north), ...w.cols(...ids)], Array(4).fill(NEW));
  }
});

test('birlesen adimin arasinda renksiz bir hal (etiket, henuz olmayan taslak) eski bagi adimda birakmaz: oteki masa taraf rengini degistirse de geri alinir', () => {
  for (const restart of [false, true]) for (const kind of ['ok', 'taslak']) {
    const w = table([BLUE, BLUE, CYAN]); // Kuzey ve Guney ayni mavi: mavi cip elle secilmis sayilir
    const [north, , east] = w.parties;
    w.desks[0].act('palette:create', { entry: { name: 'Etiket', nameEn: 'Tag', color: '#f59e0b', pattern: 'solid' } });
    const tag = { paletteId: w.s.palette.at(-1).id };
    let id = 'SYR';
    if (kind === 'ok') id = w.arrow(BLUE); else w.land(id, '#94a3b8');
    const now = () => (kind === 'ok' ? w.item(id).style : (w.item(id).pending || {}).style);
    const put = (part) => (kind === 'ok' ? w.desks[0].act('item:update', { id, patch: { style: { ...now(), ...part } } })
      : w.desks[0].act('country:update', { code: id, patch: { pending: { style: { ...PLAIN_STYLE, ...(now() || {}), ...part } } } }));
    if (kind === 'ok') put(tag); // taslakta baslangic: taslak yok
    const was = J(now() || null);
    for (const [k, part] of [partyStyle(w.tone(east)), tag, partyStyle(BLUE)].entries()) { // yarim saniye arayla: tek adim
      if (k) w.now -= 4500;
      put(part);
    }
    w.recolor(north, RED, w.desks[1]);
    if (restart) w.restart();
    clean(w.desks[0].undo());
    assert.deepEqual(J(now() || null), was, `${restart} ${kind}`);
  }
});

test('cok ikonlu islemin yalniz komutanlik bagini kaldirdigi ikon boyanmis sayilmaz', () => {
  const w = table([NEW, CYAN, GREEN]);
  const [a, b, c] = w.parties;
  const [lead, unit] = [w.icon(a, NEW), w.icon(a, NEW)];
  w.desks[0].act('command:create', { reqId: 'req-v50-a-bag1', itemId: lead, level: 'corps', members: [unit] });
  w.desks[0].act('command:setFaction', { id: lead, factionId: b, expect: [lead, unit].map((id) => ({ id, key: unitStamp(w.item(id)) })) });
  assert.deepEqual([w.item(unit).factionId, w.col(unit)], [b, NEW]);
  w.recolor(b, NEW, w.desks[0]);
  w.desks[1].act('items:bulkUpdate', { ids: [lead], patch: { factionId: c, icon: { color: GREEN } } });
  assert.equal(w.item(unit).commandId, undefined);
  clean(w.desks[1].undo());
  clean(w.desks[0].undo());
  assert.deepEqual([w.tone(b), ...w.cols(lead, unit)], [CYAN, NEW, NEW]);
});

// Rastgele: her tarafin rengini ve her ogenin kaydini hep ayni masa yazar (ayni alana iki masa yazarsa cakisma kurali gecerlidir, renk degil);
// gerisi serbest: renkler cakisir, oge el degistirir, taraf kurulur ve silinir, arada geri ve ileri alinir, sunucu yeniden acilir
// duz: geri ve ileri alma yok; her hamleden sonraki hal yazilir. pairs: araya baska bir masanin yapip hemen geri aldigi hamleler girer
// quick: hamlelerin besteki biri yarim saniye arayla gelir, ayni kayda yazan ikisi tek adimda birlesir; araya yanlis cipe basip donenler girer
// loose: her masa her kayda yazar; cakisan adim atlanir, ama kimse yabanci renk almaz ve tarafi atlanan renk adimi hicbir seyi boyamaz
function play(seed, steps, { loose = false, duz = false, pairs = false, quick = false } = {}) {
  let n = seed;
  const rnd = () => { n = (n * 1103515245 + 12345) & 0x7fffffff; return n / 0x7fffffff; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const COLORS = [BLUE, RED, NEW, CYAN, GREEN, PINK, ...(seed % 3 ? [] : ['#64748b'])];
  const count = pick([2, 3]);
  const w = table(COLORS.slice(0, count), { desks: pick([2, 2, 3]), limits: { packMin: pick([1, 3, 20]) }, extra: 1 });
  const N = w.desks.length - 1; // son masa yalniz araya girenindir
  const owner = new Map(); // oge ya da taraf -> yazan masanin sirasi
  const side = new Map(); // oge -> rengini aldigi taraflar: boyandigi an o rengi TEK basina tasiyan (ikonda yazili tarafi) ya da rengiyle birlikte boyayan
  const carried = new Map(); // oge ya da taraf -> tasidigi renkler
  const trail = [];
  const thick = new Set(); // kalinligini, boyutunu ya da opakligini oteki masanin degistirdigi kayit: kurulusu ve silinisi renkten bagimsiz olarak takilir
  const see = () => {
    for (const f of w.s.factions) carried.set(f.id, (carried.get(f.id) || new Set()).add(f.color));
    for (const id of [...w.s.items.map((i) => i.id), ...Object.keys(w.s.countries)]) carried.set(id, (carried.get(id) || new Set()).add(w.col(id)));
  };
  const desk = (id) => (loose ? Math.floor(rnd() * N) : owner.get(id));
  // was: islemden onceki renk, taraf ve etiket. Renk degismediyse boyama degildir (panel her ayarda rengi de gonderir); etiketten cipe gecmek boyamadir
  const inkOf = (id) => { const x = w.item(id); return x ? `${w.col(id)} ${x.factionId || ''} ${(x.type === 'marker' ? x.icon : x.style).paletteId || ''}` : ''; };
  const paint = (id, was = '') => {
    if (!side.has(id)) side.set(id, new Set());
    if (inkOf(id) === was) return;
    const worn = w.s.factions.filter((f) => f.color === w.col(id) && (w.item(id).type !== 'marker' || f.id === w.item(id).factionId));
    if (worn.length === 1) side.get(id).add(worn[0].id);
  };
  const add = (id) => { owner.set(id, Math.floor(rnd() * N)); paint(id); };
  for (const p of w.parties) {
    owner.set(p, Math.floor(rnd() * N));
    for (let i = 0; i < 2; i++) { add(w.arrow(w.tone(p))); add(w.icon(p, w.tone(p))); }
  }
  ['SYR', 'GRC', 'TUR-2289'].forEach((code, i) => { const p = w.parties[i % count]; w.land(code, w.tone(p)); add(code); });
  add(w.arrow(pick(COLORS))); // elle secilmis renk
  add(w.icon(w.parties[0], NEW));
  if (seed % 5 === 0) for (let i = 0; i < 22; i++) add(w.arrow(w.tone(w.parties[0]))); // paketli adim
  if (quick) w.desks[0].act('palette:create', { entry: { name: 'Etiket', nameEn: 'Tag', color: '#f59e0b', pattern: 'solid' } });
  const tag = quick && { paletteId: w.s.palette.at(-1).id };
  see();
  const look = () => Object.fromEntries([...w.s.factions.map((f) => [f.id, f.color]), ...w.s.items.map((i) => [i.id, `${w.col(i.id)} ${i.factionId || ''}`]),
    ...Object.keys(w.s.countries).flatMap((c) => [[c, w.col(c)], [`${c} taslak`, w.s.countries[c].pending?.style?.color]])]);
  const start = look();
  const base = w.desks.map((d) => d.left().undo);
  const turn = (i, dir) => {
    if (dir === 'undo' ? w.desks[i].left().undo <= base[i] : !w.desks[i].left().redo) return;
    const was = look();
    const { action: what, target } = w.desks[i].left()[dir === 'undo' ? 'undoStep' : 'redoStep'];
    const h = w.desks[i][dir]();
    trail.push(`${i}:${dir} ${what}${h.skippedCount ? ` !${h.skipped.map((x) => x.why)}` : ''}`);
    const now = look();
    if (!h.skippedCount && trail.length % 3 === 0) { // ters hamle ve yine ayni hamle: hicbir sey oynamaz
      w.desks[i][dir === 'undo' ? 'redo' : 'undo']();
      assert.deepEqual(look(), was, `tohum ${seed}: ters hamle onceki hali vermedi\n${trail.join('\n')}`);
      w.desks[i][dir]();
      assert.deepEqual(look(), now, `tohum ${seed}: yeniden ayni hal gelmedi\n${trail.join('\n')}`);
    }
    const parties = Object.keys(was).filter((k) => k.startsWith('f_'));
    if (what === 'party:update' && parties.every((k) => now[k] === was[k])) assert.deepEqual(now, was, `tohum ${seed}: taraf kaldi, ogeler boyandi\n${trail.join('\n')}`);
    if (!loose && what !== 'party:update' && what !== 'items:bulkUpdate' && !thick.has(target)) assert.equal(h.skippedCount, 0, `tohum ${seed}: geri alma takildi ${target} ${JSON.stringify(h.skipped)}\n${trail.join('\n')}`);
    for (const id of [...side.keys()]) {
      const c = w.item(id) && w.col(id);
      if (!c || !was[id] || was[id].split(' ')[0] === c) continue;
      assert.ok([id, ...side.get(id)].some((k) => carried.has(k) && carried.get(k).has(c)), `tohum ${seed}: oge yabanci renk aldi ${id} ${c}\n${trail.join('\n')}`);
    }
    see();
  };
  // Butun ogelerin ve taraflarin renkleri, yaratilis sirasiyla (kimlikler iki kosuda ayni degildir)
  const all = () => [...w.parties, ...owner.keys()].map((id) => w.tone(id) || (w.item(id) && `${w.col(id)} ${w.parties.indexOf(w.item(id).factionId)}`));
  let m = seed * 31 + 7;
  const rnd2 = () => { m = (m * 1103515245 + 12345) & 0x7fffffff; return m / 0x7fffffff; };
  const meddle = () => {
    const d = w.desks[N];
    const [was, was2, z, n2] = [look(), all(), rnd2(), d.left().undo];
    const p = w.parties[Math.floor(rnd2() * w.parties.length)];
    const x = [...side.keys()].filter((id) => w.item(id))[Math.floor(rnd2() * 5)];
    if (z < 0.6) w.recolor(p, COLORS[Math.floor(rnd2() * COLORS.length)], d);
    else if (z < 0.75) w.arrow(w.tone(p), d);
    else if (x.startsWith('i_')) d.act('item:update', { id: x, patch: w.item(x).type === 'marker' ? { factionId: p, icon: { color: w.tone(p) } } : { style: partyStyle(w.tone(p)) } });
    else w.land(x, w.tone(p), d);
    if (d.left().undo > n2) d.undo();
    assert.deepEqual([look(), all()], [was, was2], `tohum ${seed}: yap ve geri al cifti iz birakti`);
  };
  const [done, shots] = [[], []];
  for (let k = 0; k < steps; k++) {
    if (pairs && rnd2() < 0.5) meddle();
    if (quick && rnd() < 0.2) w.now -= 4500;
    if (quick && rnd() < 0.12) { // yanlis cip: Tarafsiz ya da ozel renk, hemen eskisi; tek adimda birlesir, iz birakmaz
      const x = pick([...side.keys()].filter((y) => w.item(y)));
      const [i, was, away] = [desk(x), w.col(x), pick([GREY, OWN])];
      panel(w, w.desks[i], x, { color: away });
      w.now -= 4500;
      panel(w, w.desks[i], x, { color: was });
      trail.push(`${i}:yanlis cip ${x} ${away}`);
      if (rnd() < 0.3) w.now -= 4500;
    }
    if (quick && rnd() < 0.12) { // renksiz ara hal: etiketli cizim ya da taslagi olmayan ulke; cip, etikete geri, cip ya da renk, tek adimda
      const x = pick([...side.keys()].filter((y) => w.item(y) && w.item(y).type !== 'marker'));
      const [i, land] = [desk(x), !x.startsWith('i_')];
      const put = (part) => (land ? w.desks[i].act('country:update', { code: x, patch: { pending: { style: { ...PLAIN_STYLE, ...(w.item(x).pending?.style || {}), ...part } } } })
        : panel(w, w.desks[i], x, part));
      if (!land) put(tag); // etiket kendi adimi
      const was = inkOf(x);
      const live = w.parties.filter((f) => w.tone(f));
      const end = pick([...live.map(w.tone), pick(COLORS), OWN]);
      for (const [k, part] of [partyStyle(w.tone(pick(live))), tag, partyStyle(end)].entries()) {
        if (k) w.now -= 4500;
        put(part);
      }
      paint(x, was);
      see();
      trail.push(`${i}:etiketten ${x} ${end}`);
    }
    const had = w.desks.map((d) => d.left().undo);
    const z = rnd();
    const live = w.parties.filter((p) => w.tone(p));
    const p = pick(live);
    const items = [...owner.keys()].filter((id) => side.has(id) && w.item(id));
    const id = pick(items);
    const head = desk(id);
    const isLand = !id.startsWith('i_');
    const patch = (x, d = w.desks[head]) => (isLand ? d.act('country:update', { code: id, patch: x }) : d.act('item:update', { id, patch: x }));
    if (z < 0.28 && p) { const [c, i, was] = [pick(COLORS), desk(p), look()]; w.recolor(p, c, w.desks[i]); for (const x of items) if (look()[x] !== was[x]) side.get(x).add(p); trail.push(`${i}:renk ${p} ${c}`); }
    else if (z < 0.36 && p) { const i = Math.floor(rnd() * N); const x = rnd() < 0.5 ? w.arrow(w.tone(p), w.desks[i]) : w.icon(p, w.tone(p), w.desks[i]); owner.set(x, i); paint(x); trail.push(`${i}:ciz ${x} ${p}`); }
    else if (z < 0.48 && p) {
      const was = inkOf(id);
      if (w.item(id).type === 'marker') patch({ factionId: p, ...(rnd() < 0.5 ? { icon: { color: w.tone(p) } } : {}) }); else { patch({ style: partyStyle(w.tone(p)) }); }
      paint(id, was);
      trail.push(`${head}:boya ${id} ${p}`);
    } else if (z < 0.52) { patch({ visibility: pick([PUB, ADM]) }); trail.push(`${head}:gor ${id}`); }
    else if (z < 0.58) { // panelden kalinlik, boyut, opaklik: yarisinda butun stil gider (tek oge), yarisinda yalniz alan (cok oge)
      const i = (owner.get(id) + 1) % N;
      const part = { weight: pick([2, 5, 8]), size: pick([30, 50, 60]), opacity: pick([0.5, 0.7, 0.9]) };
      const kind = w.item(id).type;
      const many = items.filter((x) => x.startsWith('i_') && w.item(x).type === kind);
      if (rnd() < 0.6 || isLand) { panel(w, w.desks[i], id, kind === 'marker' ? { size: part.size } : { weight: part.weight, opacity: part.opacity }); thick.add(id); } else {
        w.desks[i].act('items:bulkUpdate', { ids: many, patch: kind === 'marker' ? { icon: { size: part.size } } : { style: { weight: part.weight } } });
        many.forEach((x) => thick.add(x));
      }
      trail.push(`${i}:kalin ${id}`);
    }
    else if (z < 0.62 && !isLand) { w.desks[head].act('item:delete', { id }); trail.push(`${head}:sil ${id}`); }
    else if (z < 0.65 && w.parties.length < 5) { const i = Math.floor(rnd() * N); const c = pick(COLORS); const f = w.party(c, w.desks[i]); w.parties.push(f); owner.set(f, i); trail.push(`${i}:kur ${f} ${c}`); }
    else if (z < 0.67 && w.item(id).type !== 'marker') { patch({ style: { pattern: pick(['hatch', 'solid']) } }); trail.push(`${head}:desen ${id}`); }
    else if (z < 0.69 && isLand && p) { patch({ pending: { style: { ...PLAIN_STYLE, ...partyStyle(w.tone(p)), fillOpacity: 0.4 } } }); trail.push(`${head}:taslak ${id} ${p}`); }
    else if (z < 0.72) { w.restart(); trail.push('disk'); }
    else { const [i, dir] = [Math.floor(rnd() * N), rnd() < 0.65 ? 'undo' : 'redo']; if (!duz) turn(i, dir); }
    see();
    shots.push(all());
    if (duz) w.desks.forEach((d, i) => { if (d.left().undo > had[i]) done.push({ i, was: look() }); });
  }
  if (duz) return { w, done, look, trail };
  for (;;) {
    const open = w.desks.map((_, i) => i).filter((i) => i < N && w.desks[i].left().undo > base[i]);
    if (!open.length) break;
    if (rnd() < 0.1) { w.restart(); trail.push('disk'); }
    turn(pick(open), 'undo');
  }
  return { start, end: look(), trail, shots };
}

const RUN = { count: Number(process.env.V50_TUR) || 120, from: Number(process.env.V50_TOHUM) || 1, steps: Number(process.env.V50_HAMLE) || 22 }; // uzun sinama: V50_TUR=5000 V50_HAMLE=60
test('rastgele: hangi sirayla geri alinirsa alinsin baslangictaki renkler doner, kimse yabanci renk almaz', () => {
  for (let seed = RUN.from; seed < RUN.from + RUN.count; seed++) {
    const r = play(seed * 7919, RUN.steps, { quick: true });
    const bad = Object.keys(r.start).filter((k) => r.end[k] !== r.start[k]);
    assert.deepEqual(bad.map((k) => [k, r.start[k], r.end[k]]), [], `tohum ${seed}\n${r.trail.join('\n')}`);
  }
});

test('rastgele, masalar ayni kayitlara yazar: cakisan adim atlanir, yabanci renk yine dogmaz', () => {
  for (let seed = RUN.from; seed < RUN.from + RUN.count; seed++) play(seed * 104729, RUN.steps, { loose: true, quick: true });
});

test('rastgele: butun hamleler sondan basa geri alinir, sonra yinelenir; her adimda o anki renkler aynen gelir', () => {
  for (let seed = RUN.from; seed < RUN.from + RUN.count; seed++) {
    const { w, done, look, trail } = play(seed * 6271, RUN.steps, { duz: true });
    const steps = [look(), ...done.map((x) => x.was)]; // taraf kurmak geri alinmaz: sonradan kurulan durur
    const same = (k, dir) => { const now = look(); assert.deepEqual(Object.keys(steps[k]).map((id) => [id, now[id]]), Object.entries(steps[k]), `tohum ${seed}: ${dir} ${k}\n${trail.join('\n')}`); };
    for (let k = done.length - 1; k >= 0; k--) { if (seed % 2) w.restart(); clean(w.desks[done[k].i].undo()); if (k) same(k, 'geri'); else steps[0] = look(); }
    for (let k = 1; k <= done.length; k++) { if (seed % 2) w.restart(); clean(w.desks[done[k - 1].i].redo()); same(k, 'ileri'); }
  }
});

test('rastgele: baska bir masanin yapip hemen geri aldigi hamleler araya girse de butun haller ayni kalir', () => {
  for (let seed = RUN.from; seed < RUN.from + RUN.count; seed++) {
    const [a, b] = [false, true].map((pairs) => play(seed * 3571, RUN.steps, { pairs }));
    assert.deepEqual(b.shots, a.shots, `tohum ${seed}\n${b.trail.join('\n')}`);
  }
});
