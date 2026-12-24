// Zorby Map: kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. SPEC-v40 bolum 3 (U1): hava savunmasinin roket ve fuze
// atisini onlemesi. shared/combat.js'ten ayri dosya: simulateBattle'in bayt kodu V8 sinirina yaklasmasin (v22 duzeltme D-3).
// Saf hesap: rastgele sayi cekmez (beklenen deger). Sayilar oyun dengesidir (shared/combat-tables.js MISSILE_*), gercek veri degil.
//
// Akis: ates dongusu roket ve fuze satirinin yerdeki ya da denizdeki hedefe atisini, hedef ikonu ya da yolu kapsayan hava savunmasi
// varsa hemen islemez, burada bekletir (hold). Iki yanin atesi bitince land() ikon cifti basina onlenen payi doyma kuraliyla bulur
// (kamikaze ile ayni kural: onlenen pay = 1 - e^(-C/W)) ve kalan payi hedeflerin ates birikimine ekler. Kapsayan savunma yoksa
// stream() null doner ve atis eski yoldan, eski islem sirasiyla islenir: savunmasiz hedefte rapor bayt bayt eskisi
import { interceptsMissile, kmToRoute } from './strike.js';
import { detectionChance, sensorRole } from './combat-factors.js';
import { netChance } from './combat-real.js';
import {
  AMMO_USE, CARRIER_CIWS_KM, KAMIKAZE_SHARED_FIRE, MISSILE_INTERCEPT, MISSILE_STEALTH, SENSOR_MIN_COUNT, VISUAL_STEALTH,
} from './combat-tables.js';

// Yol olcumunun hizli elemesi: ucgen duzlemde cozulur, sonuc sinira paydan yakinsa ya da yol PLANE_MAX_KM'den uzunsa kuresel
// olcum (kmToRoute) yapilir. Kalabalik cephede milyonlarca ikon uclusu var. Duzlem hatasi uzakligin kupuyle buyur: kenarlari
// NEAR_PLANE_KM'nin altindaki ucgende pay 50 metredir (yoksa birkac km'lik cephede ucaksavarin cogu kuresel olcume kaliyor)
const ROUTE_PAD_KM = 2;
const PLANE_MAX_KM = 800;
const NEAR_PAD_KM = 0.05;
const NEAR_PLANE_KM = 100;
// Noktanin hedefe ve atana uzakligi ile yolun uzunlugundan: yol reach icinde mi (true, false), sinira yakinsa null
export function routeWithin(toKm, fromKm, length, reach) {
  const pad = toKm < NEAR_PLANE_KM && fromKm < NEAR_PLANE_KM && length < NEAR_PLANE_KM ? NEAR_PAD_KM : ROUTE_PAD_KM;
  if (toKm - length > reach + pad || fromKm - length > reach + pad) return false;
  if (!(length > 0.01 && length < PLANE_MAX_KM && toKm < PLANE_MAX_KM && fromKm < PLANE_MAX_KM)) return null;
  const along = (toKm * toKm + length * length - fromKm * fromKm) / (2 * length); // izdusumun hedefe uzakligi
  const off = along <= 0 ? toKm : along >= length ? fromKm : Math.sqrt(Math.max(0, toKm * toKm - along * along));
  if (off <= reach - pad) return true;
  return off > reach + pad ? false : null;
}

// sides, units: motorun yanlari ve ikonlari (uid sirali). balance: normalize denge. visual: kosullarin gozle kesif kaybi.
// view(a, b): ikon cifti gorusu (dist). real: denge realWar, senseKm: motorun ag sensoru erisimi. strikeUnit: uzaktan vurusun hedefi
export function createMissileShield({ sides, units, balance, visual, view, real, senseKm, strikeUnit }) {
  // Onleyebilen satirlar catisma boyunca degismez; calisip calismadigina her adimda bakilir. Ayni ikonda menzili ayni olan satirlar
  // tek mevzidir (site): hep ayni atislari kapsarlar
  const sites = sides.map((s) => {
    const list = new Map();
    for (const line of s.lines) {
      if (!line.cat || !(line.before > 0) || line.wing || line.ashore || !interceptsMissile(line.cat, line.pri.air)) continue;
      const reach = line.fire === 'carrier' ? CARRIER_CIWS_KM : line.range;
      const key = `${line.unit.uid}|${reach}`;
      if (!list.has(key)) list.set(key, { unit: line.unit, reach, guards: [] });
      list.get(key).guards.push({ line, ship: line.cls === 'sea', role: sensorRole(line), cap: 0, own: 0 });
    }
    return [...list.values()];
  });
  const sums = sites.map((list) => new Float64Array(list.length)); // adimda mevzinin kapsadigi atis
  const pairs = new Array(units.length * units.length); // atan ikon x hedef ikon -> bekleyen atis ya da null (kapsayan savunma yok)
  const ends = sites.map(() => new Array(units.length)); // ikonun durdugu yeri kapsayan mevziler (yolun ucu: her cift icin ayni)
  let active = [];

  function endsAt(sideIndex, unit) {
    const memo = ends[sideIndex];
    return memo[unit.uid] || (memo[unit.uid] = Uint8Array.from(sites[sideIndex], (x) => (view(x.unit, unit).dist <= x.reach ? 1 : 0)));
  }

  // Savunma atan ikon -> hedef ikon yolunu kapsiyor mu (strike.js planiyla ayni olcu: yolun en yakin noktasi)
  function covers(site, from, to) {
    const p = site.unit;
    const toKm = view(p, to).dist;
    const near = routeWithin(toKm, view(p, from).dist, view(from, to).dist, site.reach);
    if (near !== null) return near;
    const km = kmToRoute(p, from, to);
    return (Number.isFinite(km) ? km : toKm) <= site.reach;
  }

  function stream(line, target) {
    const key = line.unit.uid * units.length + target.uid;
    let pair = pairs[key];
    if (pair === undefined) {
      const list = sites[target.side.index];
      const there = endsAt(target.side.index, target);
      const here = endsAt(target.side.index, line.unit);
      const cover = []; // kapsayan mevzilerin sirasi
      for (let i = 0; i < list.length; i++) if (there[i] || here[i] || covers(list[i], line.unit, target)) cover.push(i);
      pair = cover.length ? { target, cover: Int32Array.from(cover), size: 0, packets: [] } : null;
      pairs[key] = pair;
    }
    return pair;
  }

  // size: bu hedef satira dusen atis sayisi; hit ve steady ates dongusunun hesapladigi isabet (onlemeden once)
  function hold(pair, line, aim, at, hit, steady, shot, size) {
    if (!pair.packets.length) active.push(pair);
    let pack = pair.packets[pair.packets.length - 1];
    if (!pack || pack.line !== line) pair.packets.push(pack = { line, aim, shot, size: 0, at: [], hit: [], steady: [] });
    pack.size += size;
    pack.at.push(at);
    pack.hit.push(hit);
    pack.steady.push(steady);
    pair.size += size;
  }

  // Hedef ikonu kapsayan ag sensorlerinin (radar, SAM, gemi) gorme sansi
  function networkSight(side, unit) {
    let best = 0;
    for (const x of side.sensors) {
      if (x.role !== 'network' || !(x.line.count >= SENSOR_MIN_COUNT) || !x.line.unit.joined || view(x.line.unit, unit).dist > senseKm(x.line)) continue;
      best = Math.max(best, netChance(MISSILE_STEALTH, x.line, real));
    }
    return best;
  }

  function ready(g, round) {
    const d = g.line;
    g.cap = 0;
    if (!(d.count >= SENSOR_MIN_COUNT) || !d.unit.joined || !(d.fireMod > 0)) return;
    // Kapasite kamikaze onlemesiyle ayni carpanlarla: sayi x tablo x kalite x hava onceligi x ates carpani (cephane, deneyim, denge
    // airDefense) x denge missileDefense. Ayni adimda ucaga ates etmis satirin yarisi kalir
    g.cap = d.count * MISSILE_INTERCEPT[g.ship ? 'ship' : d.cat.key] * Math.sqrt(Math.max(0, d.quality)) * d.pri.air * d.fireMod
      * (g.ship ? balance.airDefense : 1) * balance.missileDefense * (d.airRound === round ? KAMIKAZE_SHARED_FIRE : 1);
    if (g.role === 'network') g.own = netChance(MISSILE_STEALTH, d, real);
    else if (g.role === 'visual') g.own = detectionChance(MISSILE_STEALTH * VISUAL_STEALTH - (d.detection - visual));
    else g.own = 0;
  }

  // Mevzinin bu hedefe giden bir atis basina dusen kapasitesi: kapasite dalgalara buyuklukleriyle orantili bolunur
  function rateOf(site, sum, net, round) {
    let rate = 0;
    for (const g of site.guards) {
      const c = (g.cap / sum) * Math.max(net, g.own);
      if (!(c > 0)) continue;
      rate += c;
      const d = g.line;
      d.fired = true;
      d.engaged = true;
      d.missileRound = round;
      d.missileLoad = Math.min(1, sum / g.cap); // kamikazeye kalan kapasite bununla azalir (combat.js)
      d.unit.roundUse = Math.max(d.unit.roundUse, AMMO_USE[d.fire === 'carrier' ? 'air' : d.fire] || 0);
    }
    return rate;
  }

  // Adimin bekleyen atislari: onlenen pay bulunur, sag kalan pay hedeflere islenir
  function land(round) {
    if (!active.length) return;
    for (const list of sites) for (const site of list) for (const g of site.guards) ready(g, round);
    for (const sum of sums) sum.fill(0);
    for (const { target, cover, size } of active) {
      const sum = sums[target.side.index];
      for (let i = 0; i < cover.length; i++) sum[cover[i]] += size;
    }
    const rates = new Map(); // hedef ikon -> mevzi sirasiyla rateOf (-1: daha bakilmadi)
    for (const pair of active) {
      const { target, cover } = pair;
      const list = sites[target.side.index];
      const sum = sums[target.side.index];
      let row = rates.get(target.uid);
      if (!row) rates.set(target.uid, (row = { net: networkSight(target.side, target), bySite: new Float64Array(list.length).fill(-1) }));
      const { net, bySite } = row;
      let load = 0; // kapasite / atis
      for (let i = 0; i < cover.length && pair.size > 0; i++) {
        const k = cover[i];
        if (bySite[k] < 0) bySite[k] = rateOf(list[k], sum[k], net, round);
        load += bySite[k];
      }
      const pass = load > 0 ? Math.exp(-load) : 1;
      for (const { line, aim, shot, size, at, hit, steady } of pair.packets) {
        if (pass < 1) {
          line.missileDown += size * (1 - pass);
          line.missileMet = true;
        }
        for (let i = 0; i < at.length; i++) {
          const t = at[i];
          const h = hit[i] * pass;
          aim.incoming[t] += h;
          aim.steady[t] += steady[i] * pass;
          aim.touched[t] = 1;
          shot.value += h * aim.hp[t];
          if (!(h > 0)) continue;
          pair.target.underFire = true;
          if (pair.target === strikeUnit) line.hitTarget = true;
          if (h > aim.topHit[t]) {
            aim.topHit[t] = h;
            aim.topSource[t] = line;
          }
        }
      }
      pair.packets = [];
      pair.size = 0;
    }
    active = [];
  }

  return { stream, hold, land };
}

// Raporun roket ve fuze satirlari: atilan, onlenen, isabet eden (onlenmeyen). Yalniz atisina hava savunmasinin ates actigi satir
// yazilir: savunmasiz hedefte rapor eskisiyle ayni kalir. Yuvarlama artigi yanin sonraki satirina gecer: altmis ikonun birer atisinda
// satir satir yuvarlamak "hic onlenmedi" derdi
export function missileRowsOf(sides) {
  const out = [];
  for (const s of sides) {
    let left = 0;
    for (const l of s.lines) {
      if (!l.missileMet) continue;
      const fired = Math.max(1, Math.round(l.missileOut));
      const exact = l.missileDown + left;
      const downed = Math.max(0, Math.min(fired, Math.round(exact)));
      left = exact - downed;
      out.push({ itemId: l.unit.itemId, typeId: l.typeId, name: l.name, side: s.key, fired, downed, hit: fired - downed });
    }
  }
  return out;
}

export const missileSums = (rows) => rows.reduce((n, r) => ({ fired: n.fired + r.fired, downed: n.downed + r.downed, hit: n.hit + r.hit }), { fired: 0, downed: 0, hit: 0 });

// Etkenler listesine yan basina tek not (ikon basina degil: kalabalik catismada not sinirini doldurmasin)
export function missileNotes(notes, rows, sides, labels) {
  for (const s of sides) {
    const list = rows.filter((r) => r.side === s.key);
    if (!list.length) continue;
    const n = missileSums(list);
    notes.add(
      `missiles:${s.key}`,
      `Roket ve füze: ${labels[s.index]} ${n.fired} atış yaptı; hava savunması ${n.downed ? `${n.downed} tanesini önledi` : 'hiçbirini önleyemedi'}, ${n.hit} tanesi isabet etti.`,
      `Rockets and missiles: ${labels[s.index]} fired ${n.fired}; air defense ${n.downed ? `intercepted ${n.downed}` : 'intercepted none'}, ${n.hit} hit.`,
    );
  }
}
