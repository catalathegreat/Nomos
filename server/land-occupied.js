// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Isgal altindaki iller (docs/SPEC-v46.md 2 "İşgal"). Bir ilin, ulkenin
// elindeki topraginda duran dusman kara gucu, ulkenin ve muttefiklerinin oradaki gucunden buyukse il isgal altindadir. Guc, iliski ve gizlilik
// tesis isgalinin kuralidir (shared/world-inputs.js siegeOf, sidesOf); birlik gidince biter. Sinir degismez, hicbir yere yazilmaz. Sonucu
// shared/world-inputs.js landHeld okur; GET gov-held Kriz Masasinin ekranina verir. Butun sayilar oyun verisidir.
// Kayip sahibinin, kazanc tutanin delegasyonunun gordugu birliklerle hesaplanir: iki taraf da gormedigi bir birligi parasindan okumasin.
import { linkLandHeld, settingsOf, sidesOf, heldRows } from '../shared/world-inputs.js';
import { upOpen } from '../shared/econ-link.js';
import { partyCountryIndex } from '../shared/party-country.js';
import { isUnitItem, powerOf, unitTypesOf } from '../shared/army.js';
import { originWeight } from '../shared/land-weights.js';
import { isItemOwner } from '../shared/admin1.js';
import { offMap } from '../shared/gov.js';
import { normalizeHex } from '../shared/schema.js';
import { baseOf, geomHasPoint, partsOf } from './country-at.js';
import { landPoints, provinceGeom, provinceGeoms } from './land-points.js';
import { publishedMap, ownerIn } from './land-owner.js';
import { landReader, worth } from './land-held.js';
import { hasOwn, isObj } from './ops-helpers.js';

const SHORE = 0.05; // derece: sadelesmis kiyinin hemen disinda duran birlik karadadir
const KEEP = 4; // islemden onceki ve sonraki harita, onizlemeler
const SPOTS = 20000;

// Noktanin ili: { origin, i (landPoints(origin).codes sirasi) } ya da null. Il sinirlari hic degismez: bir kez bulunur
const spots = new Map();
function provinceAt(x, y) {
  const key = `${x},${y}`;
  if (spots.has(key)) return spots.get(key);
  let hit = null;
  for (const [origin, g] of baseOf('il')) {
    if (!geomHasPoint(g, x, y)) continue;
    const codes = [...provinceGeoms(origin)];
    const i = codes.findIndex(([, il]) => geomHasPoint(il, x, y));
    if (i >= 0) { hit = { origin, i, code: codes[i][0] }; break; }
  }
  if (spots.size >= SPOTS) spots.clear();
  spots.set(key, hit);
  return hit;
}

// Yayindaki haritanin okunmasi; sinirlar ayni kaldikca (birlik tasimak, tarih, para) ayni nesne kullanilir
let maps = [];
const sameShapes = (a, b) => a.length === b.length && a.every(([id, x], i) => id === b[i][0] && x.geom === b[i][1].geom && x.next === b[i][1].next);
function mapOf(state) {
  const map = publishedMap(state);
  const base = isObj(state.settings) ? state.settings.borderBase : undefined;
  let m = maps.find((x) => x.base === base && sameShapes(x.map.countries, map.countries) && sameShapes(x.map.states, map.states));
  if (m) return m;
  const reader = landReader(state);
  const owner = ownerIn(map);
  const at = new WeakMap(); // ikonun geometrisi -> { owner, prov } ya da null (geometri yerinde degistirilmez)
  const inside = new Map(); // il -> Map(sahip -> GSYIH agirligi)
  m = {
    map, base, reader,
    // Birligin durdugu yer; kiyinin hemen disindaysa en yakin kara
    spot(geometry) {
      let out = at.get(geometry);
      if (out !== undefined) return out;
      out = null;
      const [x, y] = geometry.coordinates;
      for (let k = -1; k < 8 && !out; k++) {
        const a = (k * Math.PI) / 4;
        const p = k < 0 ? [x, y] : [x + (SHORE * Math.cos(a)) / Math.max(0.2, Math.cos((y * Math.PI) / 180)), y + SHORE * Math.sin(a)];
        const who = owner(...p);
        const prov = who ? provinceAt(...p) : null;
        if (prov) out = { key: `${who} ${prov.code}`, owner: who, prov };
      }
      at.set(geometry, out);
      return out;
    },
    // Ilin, ulkenin elindeki parcasinin agirligi (kokenin resmi GSYIH'si olceginde)
    weight(prov, who) {
      if (!inside.has(prov.code)) {
        const p = landPoints(prov.origin, map.base);
        const by = new Map();
        const box = partsOf(provinceGeom(prov.code)).reduce((b, { b: c }) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])], [Infinity, Infinity, -Infinity, -Infinity]);
        const own = ownerIn(map, box);
        for (let i = 0; i < p.x.length; i++) if (p.prov[i] === prov.i) { const id = own(p.x[i], p.y[i]); by.set(id, (by.get(id) || 0) + p.g[i] * p.total[1]); }
        inside.set(prov.code, by);
      }
      return inside.get(prov.code).get(who) || 0;
    },
  };
  maps = [m, ...maps].slice(0, KEEP);
  return m;
}

// Doner: satirlar (shared/world-inputs.js heldRows), sahip ve il koduna gore sirali
function occupied(state, index) {
  state = { ...state, settings: settingsOf(state) }; // ilk girisin tam durumunda ayarlar session altindadir: sinir tabani ondan okunur
  const govs = isObj(state.govs) ? state.govs : {};
  const cardOf = (id) => (hasOwn(govs, id) && isObj(govs[id]) && !offMap(state, id) ? govs[id] : null);
  const open = (id) => { const c = cardOf(id); return !!c && upOpen(c.model); };
  const { sideOf } = sidesOf(state, index);
  const owners = Object.keys(govs).filter((id) => open(id) && !sideOf(id).none);
  if (!owners.length) return [];
  const foes = new Map(); // taraf -> herhangi bir ulkenin dusmani mi
  const hostile = (f) => { if (!foes.has(f)) foes.set(f, owners.some((id) => sideOf(id).kin(f) === 'foe')); return foes.get(f); };
  const units = (state.items || []).filter((it) => isUnitItem(it) && it.factionId && it.geometry && it.geometry.type === 'Point');
  if (!units.some((it) => hostile(it.factionId))) return [];
  const types = unitTypesOf(state);
  const m = mapOf(state);
  // once dusmanin durdugu iller, sonra o illerdeki savunanlar
  const groups = new Map();
  const put = (it, make) => {
    const s = m.spot(it.geometry);
    const kin = s && open(s.owner) ? sideOf(s.owner).kin(it.factionId) : '';
    if (!kin || (make ? kin !== 'foe' : kin === 'foe')) return;
    const key = s.key;
    const power = groups.has(key) || make ? powerOf(it, types, 'land') : 0;
    if (!power) return;
    if (!groups.has(key)) groups.set(key, { ...s, list: [] });
    groups.get(key).list.push({ it, kin, power });
  };
  for (const it of units) if (hostile(it.factionId)) put(it, true);
  if (!groups.size) return [];
  for (const it of units) put(it, false);

  const rows = [];
  for (const g of groups.values()) {
    // sees: birligi goren goz; doner: ili tutan { id: ulke ya da '', party } ya da null
    const holder = (sees) => {
      let friend = 0;
      const by = new Map();
      for (const { it, kin, power } of g.list) {
        if (!sees(it)) continue;
        if (kin !== 'foe') { friend += power; continue; }
        const id = index.of(it.factionId).owner;
        const x = by.get(id || it.factionId) || { id, party: it.factionId, power: 0 };
        x.power += power;
        by.set(id || it.factionId, x);
      }
      const list = [...by.values()];
      return list.reduce((n, x) => n + x.power, 0) > friend ? list.reduce((a, b) => (b.power > a.power ? b : a)) : null;
    };
    const top = holder(() => true);
    const { sees } = sideOf(g.owner);
    const shown = holder(sees);
    const lost = !!shown;
    const gain = [...new Set(g.list.filter((u) => u.kin === 'foe').map((u) => index.of(u.it.factionId).owner))]
      .filter((id) => id && open(id) && (holder(sideOf(id).sees) || {}).id === id).sort();
    if (!top && !lost && !gain.length) continue;
    const k = (o) => originWeight(govs[g.owner], o);
    const whole = !isItemOwner(g.owner) && !m.reader.parts(g.owner);
    const all = whole ? landPoints(g.owner).total[1] : worth(m.reader.book.of(g.owner), k)[1];
    const usd = m.weight(g.prov, g.owner);
    const share = all > 0 ? (usd * k(g.prov.origin)[1]) / all : 0;
    const by = top || shown || { id: gain[0], party: '' };
    // SPEC-v47 A2: tutanin adi. Delegasyon birligi gorur ama tarafini bilmez; taraf herkesin lejantindaysa ve gordugu ikon o renkteyse adini
    // zaten lejanttan okur. Degilse ad gitmez
    const side = shown && (state.factions || []).find((f) => f.id === shown.party);
    const row = side && side.tagId && (state.palette || []).find((c) => c.id === side.tagId && c.public === true);
    const tag = row && g.list.some(({ it }) => it.factionId === side.id && isObj(it.icon) && sees(it)
      && (it.icon.paletteId ? it.icon.paletteId === row.id : normalizeHex(it.icon.color) === normalizeHex(row.color))) ? row.id : '';
    // SPEC-v49 P-1: gercek tutan yokken satir yalniz bir delegasyonun eksik gordugunden dogar (tuttugunu ya da elinden ciktigini sanir).
    // Masa bunu isgal diye okumaz: kim saniyor ve hangi birlikleri gormuyor
    const doubt = top ? null : [...gain, ...(lost ? [g.owner] : [])].map((id) => ({ id, units: g.list.filter((u) => u.kin !== 'foe' && !sideOf(id).sees(u.it)).map((u) => u.it.id) }));
    rows.push({ code: g.prov.code, owner: g.owner, holder: by.id, party: by.party, units: g.list.filter((u) => u.kin === 'foe').map((u) => u.it.id), share: Math.min(1, share), usd, lost, gain, ...(tag ? { tag } : {}), ...(doubt ? { doubt } : {}) });
  }
  return rows.sort((a, b) => (a.owner === b.owner ? (a.code < b.code ? -1 : 1) : a.owner < b.owner ? -1 : 1));
}
linkLandHeld(occupied);

// Surec yeni acilmisken ilk hesap butun ulkelerin il dosyalarini okur (binlerce birlikte bir saniyeden uzun). Dilim dilim hazirlar: donen
// islev en cok ms calisir, bitince true doner (SPEC-v47 D4). Sonucu degistirmez, yalniz onbellekleri doldurur
export function landWarmer(state) {
  const govs = isObj(state.govs) ? Object.values(state.govs) : [];
  const units = govs.some((c) => isObj(c) && upOpen(c.model)) ? (state.items || []).filter((it) => isUnitItem(it) && it.factionId && it.geometry && it.geometry.type === 'Point') : [];
  let i = 0;
  return (ms) => {
    const end = performance.now() + ms;
    const m = units.length ? mapOf(state) : null;
    while (i < units.length && performance.now() < end) m.spot(units[i++].geometry);
    return i >= units.length;
  };
}

// Kriz Masasinin ekrani icin
export const heldList = (s) => heldRows({ ...s, govs: isObj(s.govs) ? s.govs : {} }, partyCountryIndex(s));
