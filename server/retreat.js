// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Kirilan birligin geri cekilmesi (docs/SPEC-v44.md 1.2). Simulasyonun
// on adiminda (server/war-runner.js) hesaplanir ve raporda durur: report.retreat = { moves: [{ itemId, from, to, km, home? }], stayed:
// [{ itemId, reason }] }. reason hidden: yolun ucunda birligin kendi delegelerinin gormedigi dusman var; baska yone cekilse yon onu ele verirdi.
// Yalniz battle:apply { retreat: true } ikonun yerine yazar (ayni islem, ayni geri al); kutu kapaliyken hicbir sey oynamaz.
// Kural: catismadaki karsi ikonlardan km uzaga (ikon boyu kadar, en az RETREAT_MIN_KM), denize degil, baska bir dusmanin yanina degil.
// Yon en yakin karsi ikonun tersidir; olmazsa yanlara doner. Kiyiya cikan birlik once ciktigi yere doner.
import { haversineKm } from '../shared/strike.js';
import { canSeeEntity, isAdmin } from '../shared/visibility.js';
import { ownFactionsOf } from '../shared/command.js';
import { waterBlocks } from '../shared/advance.js';
import { relationOf, unitCategory } from '../shared/units.js';
import { isFacility, isSettlement } from '../shared/facility-damage.js';
import { FORT_SET } from './ops-helpers.js';
import { monoNow } from './clock.js';

export const RETREAT_MIN_KM = 10;
export const RETREAT_MAX_KM = 40;
export const RETREAT_WAIT_MS = 3000; // yol denetiminin toplam suresi; dolunca kalan yollar yalniz ulke poligonuyla
const TURNS = [0, 30, -30, 60, -60, 90, -90];
const STRETCH = [1, 1.4, 2];
const GAP_KM = 2; // cekilen ikon kendi yaninin ikonuna bundan yakin konmaz (baska yer yoksa konur)
const STEP_M = 1e6;
const RAD = Math.PI / 180;
const KM_DEG = 111.195;

const round6 = (v) => Math.round(v * STEP_M) / STEP_M;
const pointOf = (it) => ({ lat: it.geometry.coordinates[1], lng: it.geometry.coordinates[0] });
const pair = (p) => [p.lng, p.lat];
const wrap = (d) => (((d % 360) + 540) % 360) - 180;
const cosLat = (lat) => Math.max(0.05, Math.cos(lat * RAD));
// Kisa mesafede duz yaklasim: a'dan b'ye kerteriz (derece, kuzeyden saat yonunde) ve o yonde km kadar oteki nokta
const heading = (a, b) => Math.atan2(wrap(b.lng - a.lng) * cosLat(a.lat), b.lat - a.lat) / RAD;
const ahead = (p, deg, km) => ({
  lat: round6(p.lat + (km * Math.cos(deg * RAD)) / KM_DEG), lng: round6(p.lng + (km * Math.sin(deg * RAD)) / (KM_DEG * cosLat(p.lat))),
});

const liveRows = (it, types) => (it.forces || []).filter((x) => x.count > 0 && types.has(x.typeId));

// Birligin kendi tarafindaki girislerin hepsi oteki ikonu goruyor mu (girisi olmayan tarafta siradan bir delege). Birligi hic kimse gormuyorsa evet
function sightOf(s) {
  const layers = new Map((s.layers || []).map((l) => [l.id, l]));
  const sees = (p, it) => canSeeEntity(p, it, layers.get(it.layerId));
  const plain = [{ id: '', role: 'delegate', groupIds: [] }];
  const sides = new Map();
  return (it, other) => {
    if (!sides.has(it.factionId)) {
      const own = (s.profiles || []).filter((p) => !isAdmin(p) && ownFactionsOf(s, p).has(it.factionId));
      sides.set(it.factionId, own.length ? own : plain);
    }
    return sides.get(it.factionId).every((p) => !sees(p, it) || sees(p, other));
  };
}
const metBy = (p, list) => list.some((x) => haversineKm(p, pointOf(x)) < RETREAT_MIN_KM - 0.05);

// Istekteki uzaklik (ikon boyunun haritadaki karsiligi) sinirlara cekilir
export function retreatKm(raw) {
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(Math.max(RETREAT_MIN_KM, Math.min(RETREAT_MAX_KM, n)) * 10) / 10 : RETREAT_MIN_KM;
}

// s: oturum; sides: battleSides sonucu { a, b, plan? }; report: motorun raporu; pathWater: arazi (server/terrain.js). Doner: null (cekilen
// birlik yok) ya da { moves, stayed }. Ayni girdi ve ayni arazi ayni sonucu verir (sirayla hesaplanir)
export async function planRetreats({ s, sides, report, pathWater, km: rawKm, waitMs = RETREAT_WAIT_MS }) {
  const km = retreatKm(rawKm);
  const until = monoNow() + waitMs;
  const types = new Map((s.unitTypes || []).map((u) => [u.id, u]));
  const moved = new Map((sides.plan ? sides.plan.moves : []).map((m) => [m.itemId, m]));
  const at = (it) => (moved.has(it.id) ? moved.get(it.id).to : pointOf(it));
  const unitOf = new Map(report.sides.flatMap((x) => x.units || []).map((u) => [u.itemId, u]));
  const left = (it) => ((unitOf.get(it.id) || {}).lines || []).some((l) => l.after > 0);
  const lists = [sides.a, sides.b];
  if (!lists.some((list) => list.some((it) => (unitOf.get(it.id) || {}).withdrew === true))) return null;
  const inBattle = new Set(lists.flat().map((it) => it.id));
  const seen = sightOf(s);
  const others = s.items.filter((it) => it.type === 'marker' && it.factionId && !inBattle.has(it.id) && it.status !== 'destroyed' && liveRows(it, types).length);
  const out = { moves: [], stayed: [] };
  const water = async (from, to) => {
    const late = until - monoNow();
    let timer;
    try {
      const res = late > 0 ? await Promise.race([pathWater(from, to), new Promise((resolve) => { timer = setTimeout(resolve, late); })]) : null;
      return res || await pathWater(from, to, { approx: true });
    } catch { return null; } finally { clearTimeout(timer); }
  };

  for (const [i, list] of lists.entries()) {
    const foes = lists[1 - i].filter(left).map(at);
    const taken = new Map(list.filter(left).map((it) => [it.id, at(it)]));
    for (const it of list) {
      if ((unitOf.get(it.id) || {}).withdrew !== true) continue;
      const stay = (reason) => out.stayed.push({ itemId: it.id, reason });
      if (FORT_SET.has(it.fort)) { stay('fort'); continue; }
      if (isFacility(it) || isSettlement(it)) { stay('place'); continue; }
      if (!foes.length) continue;
      await new Promise((resolve) => { setImmediate(resolve); }); // buyuk catismada oteki istekler beklemesin
      const here = at(it);
      const around = others.filter((x) => Math.abs(x.geometry.coordinates[1] - here.lat) <= 1); // en uzun cekilme 80 km
      const foeNear = around.filter((x) => relationOf(s.relations, it.factionId, x.factionId) === 'hostile');
      const hidden = foeNear.filter((x) => !seen(it, x));
      const hostile = foeNear.filter((x) => !hidden.includes(x)).map(pointOf);
      const mates = around.filter((x) => x.factionId === it.factionId && seen(it, x)).map(pointOf);
      const sea = liveRows(it, types).some((x) => unitCategory(types.get(x.typeId).category).group === 'sea');
      const apart = (p, far = RETREAT_MIN_KM) => foes.every((f) => haversineKm(p, f) >= far - 0.05) && hostile.every((f) => haversineKm(p, f) >= RETREAT_MIN_KM);
      const loose = (p) => [...taken].every(([id, q]) => id === it.id || haversineKm(p, q) >= GAP_KM) && mates.every((q) => haversineKm(p, q) >= GAP_KM);
      const near = foes.reduce((best, f) => (haversineKm(here, f) < haversineKm(here, best) ? f : best));
      const march = moved.get(it.id);
      const away = haversineKm(here, near) > 0.02 ? heading(near, here) : march ? heading(here, march.from) : 180;
      // Istenen uzaklikta yer yoksa (kucuk ada, uzaktan bakilan harita) en kisa cekilme denenir
      const spots = [...new Set([km, RETREAT_MIN_KM])].flatMap((far) => {
        const ring = TURNS.flatMap((turn) => STRETCH.map((k) => ahead(here, away + turn, far * k))).filter((p) => Math.abs(p.lat) <= 85 && Math.abs(p.lng) <= 540 && apart(p, far));
        return [...ring.filter(loose), ...ring.filter((x) => !loose(x))];
      });
      const home = march && apart(march.from) ? { lat: march.from.lat, lng: march.from.lng } : null;
      let to = march && march.landing === true ? home : null;
      let blind = false;
      for (const p of to ? [] : spots) {
        const w = await water(here, p);
        if (!w) { blind = true; continue; }
        if (sea ? w.endWater && w.waterKm >= haversineKm(here, p) * 0.9 : !w.endWater && !waterBlocks(w)) { to = p; break; }
      }
      to = to || home;
      if (!to) { stay(blind ? 'unchecked' : 'room'); continue; }
      if (metBy(to, hidden)) { stay('hidden'); continue; }
      taken.set(it.id, to);
      out.moves.push({ itemId: it.id, from: pair(here), to: pair(to), km: Math.round(haversineKm(here, to) * 10) / 10, ...(to === home ? { home: true } : {}) });
    }
  }
  return out.moves.length || out.stayed.length ? out : null;
}

// battle:apply: raporun cekilmeleri simdi de gecerli mi? Rapordan sonra varis yerinin yanina gelen dusman ikon cekilmeyi durdurur.
// ids: catismadaki ikonlar (yerleri rapordaki gibi, plan onlari zaten sayar). Doner: { to: Map(itemId -> [lng, lat]), report: raporda kalacak
// { moves, stayed, done: true } }
export function retreatNow(s, retreat, ids) {
  const types = new Map((s.unitTypes || []).map((u) => [u.id, u]));
  const known = new Set(ids);
  const to = new Map();
  const stayed = [...retreat.stayed];
  for (const m of retreat.moves) {
    const it = s.items.find((x) => x.id === m.itemId);
    if (!it) continue;
    const foes = s.items.filter((x) => x.type === 'marker' && x.factionId && !known.has(x.id) && x.status !== 'destroyed' && liveRows(x, types).length
      && relationOf(s.relations, it.factionId, x.factionId) === 'hostile');
    if (metBy({ lat: m.to[1], lng: m.to[0] }, foes)) stayed.push({ itemId: m.itemId, reason: 'room' }); else to.set(m.itemId, m.to);
  }
  return { to, report: { moves: retreat.moves.filter((m) => to.has(m.itemId)), stayed, done: true } };
}
