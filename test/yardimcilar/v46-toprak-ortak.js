// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Toprak ve ekonomi sinamalarinin ortak sahnesi (docs/SPEC-v46.md 2):
// gercek ulke verisiyle kurulu komite, gercek il ve ulke sinirlari, tek masali geri al gecmisi. Butun rakamlar komitenin kurgusudur.
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { createHistory, captureHistory } from '../../server/undo.js';
import { econView } from '../../shared/econ-link.js';

const turf = createRequire(import.meta.url)('@turf/turf');
const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
const TAB = 'sekmeAnahtari_v46t01';
export const PUB = { mode: 'public', allowedProfiles: [], allowedGroups: [] };
export const ADM = { mode: 'admin', allowedProfiles: [], allowedGroups: [] };
const json = (rel) => JSON.parse(fs.readFileSync(new URL(`../public/data/${rel}`, import.meta.url), 'utf8'));
const borders = new Map(json('countries-il.geojson').features.map((f) => [f.id, f.geometry]));
export const borderOf = (code) => borders.get(code);
const oldBorderOf = (code) => { const f = json('countries-50m.geojson').features.find((x) => (x.id || x.properties.code) === code); return f && f.geometry; };
export const provinceGeom = (code) => json(`admin1/${code.slice(0, 3)}.json`).features.find((f) => f.id === code).geometry;
const two = (fn) => (a, b) => { const r = fn(turf.featureCollection([turf.feature(a), turf.feature(b)])); return r && r.geometry; };
export const union = two(turf.union);
export const minus = two(turf.difference);
export const cross = two(turf.intersect);
export const box = (w, s, e, n) => ({ type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] });
export const copy = (x) => JSON.parse(JSON.stringify(x));

export function scene({ countries = ['TUR', 'SYR', 'IRQ'], date = '2026-01-01', base = 'il', fill = false } = {}) {
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: HASH });
  const s = newSessionData({ name: 'Toprak', admin });
  const syr = makeProfile({ username: 'suriye', displayName: 'Suriye', role: 'delegate', passHash: HASH });
  s.profiles.push(syr);
  const history = createHistory();
  let clock = 1_000_000;
  const act = (kind, payload = {}, { ctx = {} } = {}) => {
    const before = captureHistory(s, captureState(s));
    const res = applyOp(s, admin, { kind, ...payload }, ctx);
    if (!res.readOnly) history.record(s, { profile: admin, tab: TAB, op: { kind, ...payload }, res, before, now: (clock += 5000) });
    return res;
  };
  const undo = () => act('history:undo', {}, { ctx: { history: history.forTab(s, admin, TAB) } });
  act('session:update', { patch: { settings: { ...(base ? { borderBase: base } : {}), gameDate: date } } });
  const layer = act('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).data.layer.id;
  if (countries.length) act('gov:setup', { list: countries.map((id) => ({ id, kind: 'real', fill })) });
  if (countries.includes('SYR')) act('gov:update', { id: 'SYR', patch: { delegation: { profiles: [syr.id] } } });
  const view = (id) => econView({ ...s.govs[id], id }, { fx: s.settings.fx, gameDate: s.settings.gameDate, state: s });
  const c = {
    s, admin, syr, act, undo, layer, view,
    people: (id) => (s.govs[id] && s.govs[id].econ && s.govs[id].econ.population) || 0,
    gdp: (id) => (s.govs[id] ? view(id).card.econ.gdp || 0 : 0),
    total: () => Object.keys(s.govs).filter((id) => !(s.countries[id] && s.countries[id].hidden)).reduce((n, id) => n + c.people(id), 0),
    border: (id) => { const x = s.countries[id] || s.items.find((i) => i.id === id); return (x && x.geometry) || (base ? borderOf(id) : oldBorderOf(id)); },
    // elle sinir: duzenleyicinin kaydi gibi, hemen yayinda
    redraw: (code, geometry) => c.act('country:update', { code, patch: { geometry, visibility: PUB } }),
    // toprak devri: tek country:batch, taslaksiz
    give: (from, into, piece, extra = []) => {
      const side = (id, geometry) => (id.startsWith('i_') ? { kind: 'item:update', id, patch: { geometry } } : { kind: 'country:update', code: id, patch: { geometry, visibility: PUB } });
      return c.act('country:batch', { steps: [side(into, union(c.border(into), piece)), side(from, minus(c.border(from), piece)), ...extra] });
    },
    state: (geometry, o = {}) => c.act('item:create', { item: { type: 'polygon', kind: 'state', layerId: layer, title: 'Yeni devlet', geometry, visibility: PUB, ...o } }).data.item.id,
  };
  return c;
}
// Kartlarin karsilastirilan buyuklukleri (ekrandaki degerler)
export const FIELDS = ['population', 'gdp', 'budget', 'debt', 'exports', 'imports', 'laborForce', 'unemployed'];
export function sizes(c, id) {
  const v = c.view(id);
  return { ...Object.fromEntries(FIELDS.map((k) => [k, v.card.econ[k]])), inc: v.money.parts.inc, exp: v.money.parts.exp };
}
