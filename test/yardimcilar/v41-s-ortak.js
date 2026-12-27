// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v41 kol S testlerinin ortak kurulumu: haritada iki taraf, kaybi
// testin verdigi catisma (gercek battle:simulate / strike ve battle:apply islemleri; motorun yerine sayilari veren islev). Sayilar kurgudur.
import { applyOp, makeProfile } from '../../server/ops.js';
import { captureState } from '../../server/realtime.js';
import { captureHistory, createHistory } from '../../server/undo.js';
import { civilianEstimate, newsText } from '../../shared/civil.js';
import { army, country, unit } from './v41-ortak.js';

export { army, country, unit };
export const HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';

// loss: { ikon kimligi: { killed, wounded, captured } }; winner: 'A' | 'B' | 'draw'; civilians: rapora yazilacak sivil satirlar
export function engine(loss, { winner = 'draw' } = {}) {
  return (input) => ({
    mode: input.mode, rounds: input.rounds, seed: input.seed, notes: [], roundsLog: [], conditions: input.conditions,
    summary: { winner, text: 'x', textEn: 'x' },
    sides: input.sides.map((side) => ({
      key: side.key, posture: side.posture, label: side.key, lossPct: 10, broken: false,
      factions: [...new Set(side.units.map((u) => u.factionId))].map((id) => ({ id, name: id })),
      units: side.units.map((u) => ({ itemId: u.itemId, ...(u.role ? { role: u.role } : {}), lines: u.lines.map((l, i) => {
        const x = !i && loss[u.itemId] ? loss[u.itemId] : {};
        const lost = (x.killed || 0) + (x.wounded || 0) + (x.captured || 0);
        const type = input.unitTypes.find((t) => t.id === l.typeId);
        return { typeId: l.typeId, name: l.typeId, category: type.category, before: l.count, after: l.count - lost, lost, killed: x.killed || 0, wounded: x.wounded || 0, captured: x.captured || 0 };
      }) })),
    })),
  });
}

// Sivil kaybi verilen sayida yazan yerlesim listesi: [{ itemId, casualties, name?, lat?, lng? }]
export const civil = (rows) => ({
  civilianEstimate: () => rows.map((r) => ({ itemId: r.itemId, place: r.name || '', placeEn: r.name || '', casualties: r.casualties, by: 'A' })),
  newsText: () => ({ tr: '', en: '' }),
  places: rows.filter((r) => r.name).map((r) => ({ name: r.name, nameTr: r.name, lat: r.lat, lng: r.lng, pop: 500000 })),
});
export const realCivil = (places) => ({ civilianEstimate, newsText, places });

// Catisma kurar ve (apply true ise) uygular. Doner: rapor
export function battle(c, a, b, loss, { winner, civilians = [], apply = true, impact, strike = false } = {}) {
  const ctx = { simulate: engine(loss, { winner }), ...(civilians.length ? { civil: civil(civilians) } : {}) };
  const op = strike ? { kind: 'battle:strike', shooters: a, target: b[0], force: true } : { kind: 'battle:simulate', sideA: a, sideB: b, force: true };
  const { data } = applyOp(c.s, c.admin, op, ctx);
  if (!apply) return data.battle;
  return c.act('battle:apply', { id: data.battle.id, ...(impact === undefined ? {} : { impact }) }).data.battle;
}
export const preview = (c, id) => c.act('battle:impact', { id }).data;

// Turkiye (orta profil, 30 milyon) ile Suriye savasta; iki ikon Turkiye'nin dogusunda
export function war({ count = 100000, kinds = ['middle', 'middle'] } = {}) {
  const c = country(kinds[0]);
  country(kinds[1], { id: 'SYR', c });
  const a = army(c, 'TUR', 'Kuzey');
  const b = army(c, 'SYR', 'Guney');
  c.act('faction:relation', { a, b, relation: 'hostile' });
  const at = unit(c, a, count, [35, 39]);
  const bt = unit(c, b, count, [35.1, 39]);
  for (const id of ['TUR', 'SYR']) c.act('gov:model', { id, action: 'rebase' });
  return { c, a, b, at, bt, gov: (id = 'TUR') => c.s.govs[id] };
}
export function delegate(c, username, extra = {}) {
  const p = makeProfile({ username, displayName: username, role: 'delegate', passHash: HASH });
  c.s.profiles = [...c.s.profiles, { ...p, ...extra }];
  return c.s.profiles.at(-1);
}

// Bundan sonraki c.act islemleri geri alinabilir: doner { undo, redo }
export function track(c) {
  const history = createHistory();
  const tab = 'sekmeAnahtari_v41s01';
  const plain = c.act;
  let now = 1e6;
  c.act = (kind, payload = {}) => {
    const before = captureHistory(c.s, captureState(c.s));
    const op = { kind, ...payload };
    const res = applyOp(c.s, c.admin, op, {});
    history.record(c.s, { profile: c.admin, tab, op, res, before, now: (now += 5000) });
    return res;
  };
  const go = (kind) => applyOp(c.s, c.admin, { kind }, { history: history.forTab(c.s, c.admin, tab) });
  return { undo: () => go('history:undo'), redo: () => go('history:redo'), plain };
}
