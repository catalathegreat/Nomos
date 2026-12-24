// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Yaklasan isler (docs/SPEC-v44.md 2.2), yalniz Kriz Masasi:
//   settings.agenda: [{ id, date, text }] elle hatirlatma, [{ id, date, itemId, to: [boylam, enlem], km? }] ikonun varisi
// Onarim, yarali donusu, borc vadesi ve anlasma bitisi kayitli degildir, her seferinde durumdan toplanir (agendaRows). Hicbir is kendiliginden
// yapilmaz: masa basar. Gunluk yol (marchPlan) oyun olcusudur, gercek bir birligin hizi degildir. Saf modul.
import { daysBetween } from './economy.js';
import { pactsOf } from './pacts.js';
import { unitCategory } from './units.js';
import { haversineKm } from './strike.js';

export const AGENDA_MAX = 300; // komite basina veri tavani
export const AGENDA_TEXT_MAX = 200;

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => (Array.isArray(v) ? v.filter(isObj) : []);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ID_RE = /^[a-z]+_[a-z0-9]{6,24}$/;
const isDate = (v) => typeof v === 'string' && DATE_RE.test(v);
const settingsOf = (state) => { const st = (state && state.session && state.session.settings) || (state && state.settings); return isObj(st) ? st : {}; };

function normalizeEntry(raw) {
  if (!isObj(raw) || typeof raw.id !== 'string' || !ID_RE.test(raw.id) || !isDate(raw.date)) return null;
  const text = typeof raw.text === 'string' ? raw.text.trim().slice(0, AGENDA_TEXT_MAX) : '';
  const to = Array.isArray(raw.to) && raw.to.length === 2 && raw.to.every(num) && Math.abs(raw.to[1]) <= 90 && Math.abs(raw.to[0]) <= 540 ? raw.to.map((x) => Math.round(x * 1e6) / 1e6) : null;
  if (typeof raw.itemId === 'string' && ID_RE.test(raw.itemId) && to) return { id: raw.id, date: raw.date, itemId: raw.itemId, to, ...(num(raw.km) && raw.km > 0 ? { km: Math.round(raw.km) } : {}) };
  return text ? { id: raw.id, date: raw.date, text } : null;
}
export function normalizeAgenda(raw) {
  const out = new Map();
  for (const r of Array.isArray(raw) ? raw : []) {
    const x = normalizeEntry(r);
    if (x && !out.has(x.id) && out.size < AGENDA_MAX) out.set(x.id, x);
  }
  return out.size ? [...out.values()] : null;
}
export const agendaOf = (state) => { const { agenda } = settingsOf(state); return Array.isArray(agenda) ? agenda : []; };

// ---------------------------------------------------------------- liste

// Butun isler tarih sirasiyla: [{ key, kind, date, due, ... }]. kind: 'repair' | 'recover' { itemId, n }, 'loan' { owner, loan }, 'pact' { pact },
// 'note' | 'move' { entry }. due: gunu geldi. Oyun tarihi yoksa yalniz kayitli isler (hicbirinin gunu gelmez).
// Onarim ve yarali yalniz surelidir: denge repairDays 0 iken beklemez (server/ops-war-depth.js item:repair ile ayni kural). Vadesi gelen borc
// tarih ilerlerken kendiliginden odenir (shared/econ-time.js); listede yalniz haberi durur.
export function agendaRows(state) {
  const { gameDate } = settingsOf(state);
  const today = isDate(gameDate) ? gameDate : '';
  const rows = [];
  const add = (key, kind, date, more) => rows.push({ key, kind, date, due: !!today && date <= today, ...more });
  for (const x of agendaOf(state)) add(x.id, x.itemId ? 'move' : 'note', x.date, { entry: x });
  for (const p of pactsOf(state)) if (p.end && !p.over) add(p.id, 'pact', p.end, { pact: p });
  if (today) {
    const timed = isObj(state.balance) && Number(state.balance.repairDays) > 0;
    if (timed) for (const it of list(state.items)) {
      if (it.type !== 'marker') continue;
      for (const [field, kind] of [['repairs', 'repair'], ['recovering', 'recover']]) {
        const wait = list(it[field]).filter((x) => Number(x.count) > 0 && isDate(x.readyOn));
        const days = new Map(); // gunu gelenler tek satir, gelmeyenler gun basina bir satir
        for (const x of wait) { const d = x.readyOn <= today ? 'due' : x.readyOn; const y = days.get(d) || { date: x.readyOn, n: 0 }; days.set(d, { date: y.date < x.readyOn ? y.date : x.readyOn, n: y.n + Math.floor(Number(x.count)) }); }
        for (const [d, y] of days) add(`${kind}:${it.id}:${d}`, kind, y.date, { itemId: it.id, n: y.n });
      }
    }
    for (const [owner, card] of Object.entries(isObj(state.govs) ? state.govs : {})) {
      for (const l of list(card && card.loans)) if (isDate(l.due) && l.due > today) add(`loan:${owner}:${l.k}`, 'loan', l.due, { owner, loan: l });
    }
  }
  return rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.key < b.key ? -1 : 1));
}
// (from, to] araliginda vadesi gelen isler
export const dueBetween = (rows, from, to) => rows.filter((x) => x.date > from && x.date <= to);
export const daysTo = (from, to) => (isDate(from) && isDate(to) ? daysBetween(from, to) : 0);

// ---------------------------------------------------------------- kac gunde varir

// Kategorinin bir gunde alacagi yol (km, kus ucusu; oyun olcusu)
const PACE = Object.freeze({
  infantry: 30, militia: 25, special_forces: 40, machine_gun: 30, atgm: 30, mortar: 30, manpads: 30, hq: 60, logistics: 80, ew: 60, radar: 50,
  tank: 60, ifv: 80, artillery: 50, rocket_artillery: 60, aa_gun: 50, sam: 40,
  fighter: 3000, bomber: 5000, helicopter: 600, drone: 1000, loitering_munition: 600,
  warship: 600, missile_ship: 600, submarine: 450, carrier: 500,
});
const PACE_DEFAULT = 50; // birlik listesi bos ikon

// En yavas birlik belirler; gemi varsa kara birligi gemidedir, yalniz gemiler sayilir. types: Map(id -> birlik turu)
// Doner: { km, days (en az 1), pace, category (belirleyen kategori ya da '') }
export function marchPlan(item, to, types) {
  const [lng, lat] = item.geometry.coordinates;
  const km = haversineKm({ lat, lng }, to);
  const cats = list(item.forces).filter((x) => x.count > 0).map((x) => unitCategory((types.get(x.typeId) || {}).category)).filter(Boolean);
  const ships = cats.filter((c) => c.group === 'sea');
  const slow = (ships.length ? ships : cats).reduce((a, c) => (!a || PACE[c.key] < PACE[a.key] ? c : a), null);
  const pace = slow ? PACE[slow.key] : PACE_DEFAULT;
  return { km, pace, days: Math.max(1, Math.ceil(km / pace - 0.05)), category: slow ? slow.key : '' };
}
