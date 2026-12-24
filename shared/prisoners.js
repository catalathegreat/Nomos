// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Birakilan esirlerin donebilecegi birlikler (docs/SPEC-v46.md, O11).
// Esir defteri (faction.held) sayi tutar; esirin geldigi birlik uygulanmis raporlardan okunur. SPEC-v47 C1: teslim alinan birlik haritadan
// kalkar ve defter satirinda (held[].units) oldugu gibi saklanir, esirleri birakilinca yerine doner. Saf modul, yalniz masada.
import { relationOf, unitCategory } from './units.js';
import { crewOf } from './crew.js';
import { encircled } from './encircle.js';
import { isUnitItem, unitTypesOf } from './army.js';
import { airWingMaxOf, embarkedTotal } from './airwing.js';

const arr = (v) => (Array.isArray(v) ? v : []);
const whole = (v) => Math.max(0, Math.floor(Number(v)) || 0);

// Birligin insanlari: askerler ve araclarin murettebati; onarimda, iyilesmede ve gemide bekleyenler dahil. types: Map(kimlik -> tur)
export function peopleOf(item, types) {
  const men = (x) => { const u = types.get(x && x.typeId); return u ? whole(x.count) * crewOf(u.category) : 0; };
  return ['forces', 'repairs', 'recovering'].reduce((n, k) => n + arr(item && item[k]).reduce((m, x) => m + men(x) + arr(x && x.embarked).reduce((q, e) => q + men(e), 0), 0), 0);
}

// Teslim alinmis birligin count esirle geri donen parcasi: { forces, repairs, recovering, people }. SPEC-v49 S-7: her satir esirin oranina
// asagi yuvarlanir, kalan kisiler murettebati sigan satirlari tamamlar; donen insan (people) count'u asmaz, sigmayan esir kalir.
// Insansiz arac oraniyla, gemideki ucak gemisiyle ve kapasitesi kadar doner
export function partReturn(item, types, count) {
  const even = fill(item, types, count, true);
  if (even.people === count) return even;
  const big = fill(item, types, count, false); // once buyuk murettebatlilar: 20 esirle 3 tank (12 kisi) degil 1 batarya doner
  return big.people > even.people ? big : even;
}
function fill(item, types, count, even) {
  const keys = ['forces', 'repairs', 'recovering'];
  const full = peopleOf(item, types);
  const all = [];
  const entry = (x, ship = null) => ({ x, ship, men: crewOf(types.get(x.typeId).category), max: whole(x.count), want: (whole(x.count) * count) / full, got: 0, deck: [] });
  const rows = keys.map((k) => arr(item && item[k]).filter((x) => x && types.has(x.typeId)).map((x) => {
    const row = entry(x);
    row.deck = arr(x.embarked).filter((e) => e && types.has(e.typeId)).map((e) => entry(e, row));
    all.push(row, ...row.deck);
    return row;
  }));
  // Gemi basina kart kapasitesi; kart sonradan kucultulduyse gemideki kadar
  const perShip = (ship) => Math.max(airWingMaxOf(types.get(ship.x.typeId)), ship.max ? embarkedTotal(ship.x.embarked) / ship.max : 0);
  const room = (e) => Math.min(e.max - e.got, e.ship ? Math.floor(e.ship.got * perShip(e.ship) + 1e-9) - e.ship.deck.reduce((n, y) => n + y.got, 0) : Infinity);
  let rest = count;
  const give = (e, n) => { const k = Math.max(0, Math.min(n, room(e), e.men ? Math.floor(rest / e.men) : n)); e.got += k; rest -= k * e.men; return k; };
  if (even) for (const e of all) give(e, e.men ? Math.floor(e.want + 1e-9) : 0); // gemi satiri kendi ucaklarindan once
  const crewed = all.filter((e) => e.men > 0);
  if (even) for (const e of [...crewed].sort((a, b) => (b.want - b.got) - (a.want - a.got))) if (e.want > e.got) give(e, 1);
  for (let more = true; more && rest > 0;) {
    more = false;
    for (const e of [...crewed].sort((a, b) => b.men - a.men)) if (give(e, Infinity)) more = true;
  }
  for (const e of all) if (!e.men) give(e, Math.round(e.want)); // insansiz arac gemiler belli olunca
  const out = (e) => ({ ...e.x, count: e.got, ...(Array.isArray(e.x.embarked) ? { embarked: e.deck.filter((d) => d.got > 0 || !d.max).map(out) } : {}) });
  return { ...Object.fromEntries(keys.map((k, i) => [k, rows[i].filter((e) => e.got > 0).map(out)])), people: count - rest };
}

// Birligi kim teslim alabilir: once cevreleyen taraf (en yakini once), sonra en yakin dusman, sonra otekiler.
// Doner: [{ id, around: cevreleyen birlik sayisi, km: en yakin birligine uzaklik ya da null, hostile }]
export function captorsOf(state, item) {
  const ring = new Set(encircled(state).get(item.id) || []);
  const [lng, lat] = item.geometry.coordinates;
  const cos = Math.cos((lat * Math.PI) / 180);
  const kmTo = (it) => {
    const [x, y] = it.geometry.coordinates;
    let dx = Math.abs(x - lng);
    if (dx > 180) dx = 360 - dx;
    return Math.hypot(dx * cos, y - lat) * 111.19; // sira icin duz hesap yeter
  };
  const out = new Map(arr(state && state.factions).filter((f) => f.id !== item.factionId)
    .map((f) => [f.id, { id: f.id, around: 0, km: null, hostile: relationOf(state.relations, f.id, item.factionId) === 'hostile' }]));
  for (const it of arr(state && state.items)) {
    const x = isUnitItem(it) ? out.get(it.factionId) : null;
    if (!x) continue;
    const km = kmTo(it);
    if (x.km === null || km < x.km) x.km = km;
    if (ring.has(it.id)) x.around += 1;
  }
  return [...out.values()].sort((a, b) => b.around - a.around || b.hostile - a.hostile || (a.km ?? Infinity) - (b.km ?? Infinity));
}

const captivesOf = (state, holderId, ownerId) => {
  const holder = arr(state && state.factions).find((f) => f.id === holderId);
  const row = arr(holder && holder.held).find((x) => x.factionId === ownerId);
  return arr(row && row.units);
};

// Sira: once esirlerin geldigi birlikler (cok esir veren once), sonra tarafin piyadesi olan oteki birlikleri (kalabalik once).
// Doner: [{ id, typeId: donenlerin yazilacagi tur, from: o birlikten alinan esir sayisi }]. Piyadesi olmayan birlik (murettebat) listede yok.
// En basta teslim alinmis birlikler: { id, typeId: '', from: butun insanlari, back: true, item: saklanan hali }
export function prisonerHomes(state, holderId, ownerId) {
  const foot = new Set(arr(state && state.unitTypes).filter((u) => (unitCategory(u.category) || {}).targetClass === 'infantry').map((u) => u.id));
  const taken = new Map(); // ikon -> Map(tur -> esir)
  for (const b of arr(state && state.battles)) {
    if (!b || b.applied !== true) continue;
    for (const side of arr(b.sides)) {
      if (!side || side.captor !== holderId) continue;
      for (const u of arr(side.units)) {
        for (const l of arr(u && u.lines)) {
          if (!whole(l.captured) || !foot.has(l.typeId)) continue;
          if (!taken.has(u.itemId)) taken.set(u.itemId, new Map());
          const x = taken.get(u.itemId);
          x.set(l.typeId, (x.get(l.typeId) || 0) + whole(l.captured));
        }
      }
    }
  }
  const types = unitTypesOf(state);
  const back = captivesOf(state, holderId, ownerId).map((item) => ({ id: item.id, typeId: '', from: peopleOf(item, types), back: true, item })).filter((x) => x.from > 0);
  const own = new Set(back.map((x) => x.id));
  const most = (pairs) => [...pairs].sort((a, b) => b[1] - a[1])[0];
  return [...back, ...arr(state && state.items).filter((it) => it && it.type === 'marker' && it.factionId === ownerId && it.status !== 'planned' && !own.has(it.id)).map((it) => {
    const x = taken.get(it.id);
    const foots = most(arr(it.forces).filter((f) => foot.has(f.typeId) && f.count > 0).map((f) => [f.typeId, f.count]));
    const best = x ? most(x) : foots;
    return best ? { id: it.id, typeId: best[0], from: x ? [...x.values()].reduce((n, v) => n + v, 0) : 0, size: foots ? foots[1] : 0 } : null;
  }).filter(Boolean).sort((a, b) => b.from - a.from || b.size - a.size).map(({ size, ...x }) => x)]; // eslint-disable-line no-unused-vars
}
