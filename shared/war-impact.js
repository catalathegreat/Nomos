// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Catisma raporunun ulkelere etkisi (docs/SPEC-v41.md 2). Asker
// kaybi tarafin ulkesinden, sivil kayip yerlesimin bulundugu ulkeden duser. Saf modul; sunucu (server/ops-impact.js) ayni islevle hem
// uygular hem onizler. Butun sayilar oyun verisidir.
//   warLosses(report, state, { index, ownerAt }) -> { by: Map(ulke -> { won, rest }), stray: [taraf], people }
//   applyWarLosses(card, entry, { date, impact }) -> yeni kart (shared/army.js applyLosses yolu)
//   impactRow(owner, entry, once, sonra) -> raporda saklanan ve ekranda yazilan satir; impactRows(report): okunurken temizlenmis satirlar
import { tallyReports } from './casualty.js';
import { applyLosses, weightOf } from './army.js';
import { isOwnerValue } from './admin1.js';
import { isLevel } from './gov.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const PEOPLE = Object.freeze(['dead', 'wounded', 'captured', 'civilians']);
const none = () => ({ dead: 0, wounded: 0, captured: 0, civilians: 0 });
const total = (x) => PEOPLE.reduce((n, k) => n + x[k], 0);

// Yenen yan (A | B) ya da '' (karar yok, uzaktan vurus)
export function winnerOf(report) {
  const w = report && report.mode !== 'strike' && isObj(report.summary) ? report.summary.winner : '';
  return w === 'A' || w === 'B' ? w : '';
}

// Kayiplar bilancoyla (shared/casualty.js) ayni kuraldan sayilir: yalniz haritaya islenen ikonlar; olu, yarali ve esir ayri; harcanan
// muhimmat, arac ve yapi kisi degildir, aracin murettebati kisidir (SPEC-v46 Y1; gear: yitirilen aracin asker esdegeri, yalniz yorar). Kazanan tarafin payi (won) ayri durur, daha az yorar; iki yanda birden savasan taraf kazanmis
// sayilmaz. Ic savasta (iki yan ayni ulkenin) paylar ayni ulkede toplanir. Sivil kayip yenik payla (rest) yazilir, ulkenin butun
// taraflari kazandiysa kazanan payiyla. ownerAt(sivil satiri) -> ulke ya da ''. stray: kaybi olan ama ulkesi bulunmayan taraflar
export function warLosses(report, state, { index, ownerAt = () => '' } = {}) {
  const by = new Map();
  const stray = [];
  const entryOf = (owner) => { if (!by.has(owner)) by.set(owner, { won: none(), rest: none() }); return by.get(owner); };
  const sides = arr(report && report.sides);
  const winner = winnerOf(report);
  const itemFactions = new Map(arr(state && state.items).map((it) => [it.id, it.factionId]));
  // SPEC-v46 1: gideri tarafinin ulkesinden baska birine bagli ikon ayri toplanir (anahtar: taraf ve odeyen)
  const payers = new Map(); // anahtar -> odeyen ulke ('' hic kimse)
  const stamps = isObj(report) && isObj(report.unitFactions) ? { ...report.unitFactions } : {};
  for (const it of index ? arr(state && state.items) : []) {
    const pay = it.payer ? index.payerOf(it) : null;
    const fid = pay && pay.from === 'item' ? stamps[it.id] || it.factionId : '';
    if (!fid) continue;
    const key = `${fid}|${pay.owner || '-'}`;
    payers.set(key, pay.owner);
    stamps[it.id] = key;
  }
  const fight = { ...(isObj(report) ? report : {}), applied: true, civilians: [], ...(payers.size ? { unitFactions: stamps } : {}) };
  // taraf -> { sides: katildigi yanlar, x: kayiplari }
  const parties = new Map();
  sides.forEach((side, i) => {
    const one = { ...fight, sides: sides.map((s, k) => (k === i ? s : { ...(isObj(s) ? s : {}), units: [] })) };
    for (const f of arr(side && side.units)) {
      const id = stamps[f && f.itemId] || itemFactions.get(f && f.itemId);
      if (id && !parties.has(id)) parties.set(id, { sides: new Set(), x: none() });
      if (id) parties.get(id).sides.add(isObj(side) ? side.key : i);
    }
    const decks = arr(fight.carrier).filter((c) => isObj(c) && isObj(side) && c.side === side.key);
    for (const r of tallyReports([{ ...one, carrier: decks }], { itemFactions, weigh: weightOf }).rows) {
      if (!parties.has(r.factionId)) parties.set(r.factionId, { sides: new Set([isObj(side) ? side.key : i]), x: none() });
      const { x } = parties.get(r.factionId);
      x.dead += r.killed + r.untypedPersonnel;
      x.wounded += r.wounded;
      x.captured += r.captured;
      if (r.gear) x.gear = (x.gear || 0) + r.gear;
    }
  });
  const fought = new Map(); // ulke -> butun taraflari kazandi mi
  for (const [id, { sides: on, x }] of parties) {
    const owner = payers.has(id) ? payers.get(id) : id && index ? index.of(id).owner : '';
    const won = !!winner && on.size === 1 && on.has(winner);
    if (owner) fought.set(owner, won && fought.get(owner) !== false);
    if (!total(x)) continue;
    if (!owner) { if (id && !payers.has(id)) stray.push(id); continue; } // elle "Ülkesi yok" secilen ikon eksik sayilmaz
    const to = entryOf(owner)[won ? 'won' : 'rest'];
    for (const k of PEOPLE) to[k] += x[k];
    if (x.gear) to.gear = (to.gear || 0) + x.gear;
  }
  for (const c of arr(report && report.civilians)) {
    const n = isObj(c) ? Math.round(Number(c.casualties)) : 0;
    const owner = n > 0 ? ownerAt(c) : '';
    if (owner) entryOf(owner)[fought.get(owner) ? 'won' : 'rest'].civilians += n;
  }
  return { by, stray };
}

export function applyWarLosses(card, entry, { date = '', impact = 1 } = {}) {
  const next = applyLosses(card, entry.won, { date, impact, won: true });
  return applyLosses(next, entry.rest, { date, impact });
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
// before, after: shared/econ-link.js econView (ayni kart, uygulamadan once ve sonra). Degismeyen deger yazilmaz.
export function impactRow(owner, entry, before, after) {
  const out = { owner };
  for (const k of PEOPLE) { const n = entry.won[k] + entry.rest[k]; if (n) out[k] = n; }
  const pair = (key, a, b, d) => { if (num(a) && num(b) && round(a, d) !== round(b, d)) out[key] = [round(a, d), round(b, d)]; };
  const E = (v) => (isObj(v.card.econ) ? v.card.econ : {});
  pair('population', E(before).population, E(after).population, 0);
  pair('fatigue', before.calc.warFatigue || 0, after.calc.warFatigue || 0, 0);
  pair('growth', E(before).gdpGrowth, E(after).gdpGrowth, 1);
  // derece kurallari ay basinda isler: hedef bu catismayla asagi indiyse soylenir
  const key = 'welfare.stability';
  const level = (v) => (isObj(v.card.welfare) && isLevel(v.card.welfare.stability) ? v.card.welfare.stability : '');
  if (level(before) && level(after) && level(before) !== level(after)) out.stability = [level(before), level(after)];
  const off = isObj(after.why) && isObj(after.why[key]) && num(after.why[key].off) ? after.why[key].off : 0;
  if (num(before.eq[key]) && num(after.eq[key]) && after.eq[key] < before.eq[key] && after.eq[key] < off && level(after) !== 'none') out.falls = true;
  return out;
}

// Raporda saklanan satirlar (elle yazilmis ya da bozuk dosya ekrani dusurmesin)
export function impactRows(report) {
  const isPair = (v, ok) => Array.isArray(v) && v.length === 2 && v.every(ok);
  return arr(report && report.impact).filter((x) => isObj(x) && isOwnerValue(x.owner)).map((x) => ({
    owner: x.owner,
    ...Object.fromEntries(PEOPLE.filter((k) => num(x[k]) && x[k] > 0).map((k) => [k, x[k]])),
    ...Object.fromEntries(['population', 'fatigue', 'growth'].filter((k) => isPair(x[k], num)).map((k) => [k, x[k]])),
    ...(isPair(x.stability, isLevel) ? { stability: x.stability } : {}),
    ...(x.falls === true ? { falls: true } : {}),
  }));
}
