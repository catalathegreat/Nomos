// Zorby Map: kurgusal Model BM kriz haritasi. Savas bilancosu (SPEC-v15 4): masa oyununun uygulanmis catisma
// raporlarindan taraf (faction) basina kurgusal kayip tablosu ve iki dilli bulten metni. Saf moduldur: ag, DOM, saat
// yok. Istemci /shared/casualty.js, testler ../shared/casualty.js olarak alir. Hesap yalniz Kriz Masasinin elindeki
// raporlarla yapilir; catisma kayitlari delegeye hic gitmez, bilanco da gitmez.
//
// Kurallar (SPEC-v15 4, tasarim-bilanco 2.3):
// - Yalniz applied === true raporlar sayilir; deneme simulasyonu sayilmaz.
// - Yalniz report.basis icindeki ikonlarin kaybi sayilir (haritaya yazilmayan perdeleyici sayilmaz).
// - Piyade: Kayip = lost; Olu once satirdaki killed alanindan, yoksa lost - wounded - captured. Arac, ucak, gemi: kalici
//   kayip lost - damaged, onarima giden damaged ayri. Harcanan kamikaze muhimmati (line.spent, SPEC-v21) kayba girmez.
// - Ucak gemisinin tanimli hava grubu (SPEC-v22 2.10, report.carrier[].embarked): dusurulen (lost) ve batan gemiyle giden
//   (withShip) hava araci geminin tarafina arac kaybidir (battle:apply gemiden kalici dusurur), payi airWing alaninda.
//   Soyut hava grubu (v21, embarked yok) sayilmaz: her catismada tam baslar, haritada kalici kayip yoktur.
// - SPEC-v46 Y1: kalici arac kaybinin murettebati (line.crew, embarked[].crew) kisi kaybina girer, payi crew alaninda. Eski raporda alan yok.
// - Sivil kayip ates eden yana yazilir (civil.js attackerIndex); o yanda birden cok taraf varsa "ortak" satiri.
// - Yarali donusu ve esir degisimi dusulmez: bilanco catisma anindaki kaybi sayar.
// - SPEC-v44 1.6: 50 rapor siniri yuzunden dusen uygulanmis raporun yerinde toplami kalir (reportTotal); bilanco onu aynen sayar.

import { attackerIndex, formatGameDate } from './civil.js';
import { unitCategory } from './units.js';
import { isStructureLine, outcomeOf } from './combat-report.js';
import { embarkCategoryOf } from './airwing.js';
import { crewLoss } from './crew.js';
import { joinBilingual, paragraphBudget } from './bulletin-text.js';
import { BULLETIN_TEXT_MAX } from './bulletins.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const arr = (v) => (Array.isArray(v) ? v : []);
// Her sayi tam sayiya iner; sonlu ve 0 ya da ustu degilse 0
const num = (v) => {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? n : 0;
};
const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
const isoOf = (v) => (typeof v === 'string' && ISO_RE.test(v) ? v : null);
const timeOf = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export const UNKNOWN_FACTION = ''; // "tarafi belirsiz" satirinin anahtari

const COLS = ['personnel', 'killed', 'wounded', 'captured', 'untypedPersonnel', 'vehicles', 'damaged', 'civilians'];
const PARTS = ['airWing', 'crew']; // toplamin icindeki pay, yalniz varken: arac kaybindan ucak gemisinin hava grubu, kisi kaybindan murettebat
const zero = () => Object.fromEntries(COLS.map((k) => [k, 0]));
function addCrew(row, line) {
  const x = crewLoss(line);
  const n = x.killed + x.wounded + x.captured;
  if (!n) return;
  for (const k of ['killed', 'wounded', 'captured']) row[k] += x[k];
  row.personnel += n;
  row.crew = (row.crew || 0) + n;
}

// Raporun aralikta olup olmadigi. Donus: 'in' | 'out' | 'nodate'
// time: appliedAt (yoksa createdAt, o da yoksa 0 = oturumun basi); uc kurali from < t <= to (tur kaydi aninda uygulanan
// rapor o tura aittir). from null ise alt sinir yok (0 dahil). gameDate: iki uc dahil; tarihsiz rapor sayilmaz.
function rangeTest(report, range) {
  if (!isObj(range) || range.kind === 'all' || !range.kind) return 'in';
  if (range.kind === 'time') {
    const t = timeOf(report.appliedAt) ?? timeOf(report.createdAt) ?? 0;
    const from = timeOf(range.from);
    const to = timeOf(range.to);
    if (from !== null && !(t > from)) return 'out';
    if (to !== null && !(t <= to)) return 'out';
    return 'in';
  }
  if (range.kind === 'gameDate') {
    const d = isoOf(report.gameDate);
    if (!d) return 'nodate';
    const from = isoOf(range.from);
    const to = isoOf(range.to);
    if (from && d < from) return 'out';
    if (to && d > to) return 'out';
    return 'in';
  }
  return 'in';
}

function sideFactionIds(side) {
  const ids = [];
  for (const f of arr(side && side.factions)) {
    const id = isObj(f) && typeof f.id === 'string' ? f.id : '';
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

// Birimin tarafi. Cozum sirasi (SPEC-v15 4): raporun unitFactions damgasi, yanin tek tarafi, ikonun bugunku tarafi,
// bulunamazsa belirsiz. Rol tasiyan birim (perdeleyici, onleme ucagi) icin yanin taraf listesi kanit degildir (motor o
// listeyi yalniz rolsuz ana birimlerden toplar, combat.js factionsOf); onda ikonun bugunku tarafi yandan once gelir.
function unitFaction(report, side, unit, itemFactions) {
  const stamped = isObj(report.unitFactions) ? report.unitFactions[unit.itemId] : undefined;
  if (typeof stamped === 'string' && stamped) return stamped;
  const ids = sideFactionIds(side);
  const single = ids.length === 1 ? ids[0] : '';
  const current = itemFactions && typeof itemFactions.get === 'function' ? itemFactions.get(unit.itemId) : undefined;
  const now = typeof current === 'string' && current ? current : '';
  if (unit.role) return now || single || UNKNOWN_FACTION;
  return single || now || UNKNOWN_FACTION;
}

function asMap(v) {
  if (v instanceof Map) return v;
  if (isObj(v)) return new Map(Object.entries(v));
  return new Map();
}

// tallyReports(reports, { range, factions, itemFactions, only, locale, weigh })
// range: { kind: 'all' } | { kind: 'time', from, to } (ms) | { kind: 'gameDate', from, to } ('YYYY-MM-DD')
// factions: bugunku faction listesi [{ id, name, order }] (ad ve sira); itemFactions: Map(itemId -> bugunku factionId)
// weigh(kategori): verilirse murettebatli kalici arac kaybinin agirlikli toplami gear alaninda (shared/war-impact.js)
export function tallyReports(reports, opts = {}) {
  const { range = { kind: 'all' }, factions = [], only = null, locale = 'tr', weigh = null } = isObj(opts) ? opts : {};
  const itemFactions = asMap(isObj(opts) ? opts.itemFactions : null);
  const rows = new Map(); // factionId -> sayilar
  const joint = new Map(); // siralanmis kimlikler -> { factionIds, civilians }
  const reportNames = new Map(); // factionId -> rapordaki ad (en yeni rapor kazanir)
  const res = { counted: 0, unapplied: 0, outOfRange: 0, noDate: 0, untypedReports: 0, firstDate: null, lastDate: null };
  const rowOf = (fid) => {
    if (!rows.has(fid)) rows.set(fid, zero());
    return rows.get(fid);
  };
  const want = (fid) => !(only instanceof Set) || only.has(fid);

  const list = arr(reports).filter(isObj)
    .map((r, i) => ({ r, i }))
    .sort((a, b) => ((timeOf(a.r.createdAt) || 0) - (timeOf(b.r.createdAt) || 0)) || (a.i - b.i))
    .map((x) => x.r);
  for (const report of list) {
    if (report.applied !== true) { res.unapplied += 1; continue; }
    const where = rangeTest(report, range);
    if (where === 'nodate') { res.noDate += 1; continue; }
    if (where === 'out') { res.outOfRange += 1; continue; }
    res.counted += 1;
    const d = isoOf(report.gameDate);
    if (d) {
      if (!res.firstDate || d < res.firstDate) res.firstDate = d;
      if (!res.lastDate || d > res.lastDate) res.lastDate = d;
    }
    const sides = arr(report.sides);
    for (const side of sides) {
      for (const f of arr(side && side.factions)) {
        if (isObj(f) && typeof f.id === 'string' && f.id && typeof f.name === 'string' && f.name) reportNames.set(f.id, f.name);
      }
    }
    if (isObj(report.total)) { // SPEC-v44 1.6
      for (const x of arr(report.total.rows)) {
        if (!isObj(x) || typeof x.factionId !== 'string' || !want(x.factionId)) continue;
        const row = rowOf(x.factionId);
        for (const k of COLS) row[k] += num(x[k]);
        for (const k of PARTS) if (num(x[k])) row[k] = (row[k] || 0) + num(x[k]);
      }
      for (const x of arr(report.total.joint)) {
        const fids = isObj(x) ? arr(x.factionIds) : [];
        if (!fids.length || (only instanceof Set && !fids.some(want))) continue;
        const key = fids.join('|');
        if (!joint.has(key)) joint.set(key, { factionIds: fids, civilians: 0 });
        joint.get(key).civilians += num(x.civilians);
      }
      if (report.total.untyped === true) res.untypedReports += 1;
      continue;
    }
    const basis = new Set(arr(report.basis).filter(isObj).map((b) => b.itemId).filter((id) => typeof id === 'string' && id));
    const typed = 'conditions' in report;
    let untyped = false;
    const counted = new Set(); // ayni ikon raporda iki kez gecerse bir kez sayilir
    const sideFids = sides.map(() => new Set());
    sides.forEach((side, si) => {
      for (const unit of arr(side && side.units)) {
        if (!isObj(unit) || typeof unit.itemId !== 'string' || !basis.has(unit.itemId)) continue;
        if (unit.role === 'observer') continue;
        // SPEC-v36 4: uzaktan vurulan birliksiz tesis (yalniz yapi satiri) bir kuvvet degildir: ne kayip ne taraf
        if (arr(unit.lines).some(isStructureLine) && arr(unit.lines).every(isStructureLine)) continue;
        const fid = unitFaction(report, side, unit, itemFactions);
        sideFids[si].add(fid);
        if (counted.has(unit.itemId)) continue;
        counted.add(unit.itemId);
        if (!want(fid)) continue;
        const row = rowOf(fid);
        for (const line of arr(unit.lines)) {
          if (!isObj(line) || isStructureLine(line)) continue; // SPEC-v36 4: yapi birlik kaybi degil
          const cat = unitCategory(line.category);
          if (!cat) continue;
          // SPEC-v21: harcanan kamikaze muhimmati (spent) kayip degildir; alani tasimayan satirda 0
          const lost = Math.max(0, num(line.lost) - num(line.spent));
          if (cat.targetClass === 'infantry') {
            row.personnel += lost;
            if (!typed && !['killed', 'wounded', 'captured'].some((k) => k in line)) {
              row.untypedPersonnel += lost;
              if (lost) untyped = true;
              continue;
            }
            const wounded = num(line.wounded);
            const captured = num(line.captured);
            const killed = 'killed' in line ? num(line.killed) : Math.max(0, lost - wounded - captured);
            row.killed += killed;
            row.wounded += wounded;
            row.captured += captured;
          } else if (['vehicle', 'air', 'sea'].includes(cat.targetClass)) {
            const damaged = Math.min(lost, num(line.damaged));
            row.vehicles += Math.max(0, lost - damaged);
            row.damaged += damaged;
            addCrew(row, line);
            if (weigh && isObj(line.crew)) row.gear = (row.gear || 0) + Math.max(0, lost - damaged) * weigh(cat.key);
          }
        }
      }
    });
    // SPEC-v22 2.10: tanimli hava grubunun kalici kaybi. Gemi ikonu basis icinde olmali (battle:apply yalniz onlara yazar);
    // taraf birim kuraliyla (unitFaction), gemi raporun birim tablosunda yoksa yan anahtari ve rol. Ayni gemi satiri bir kez
    const decks = new Set();
    for (const c of arr(report.carrier)) {
      if (!isObj(c) || !Array.isArray(c.embarked) || typeof c.itemId !== 'string' || !basis.has(c.itemId)) continue;
      const key = `${c.itemId}|${c.typeId}`;
      if (decks.has(key)) continue;
      decks.add(key);
      let side = sides.find((x) => arr(x && x.units).some((u) => isObj(u) && u.itemId === c.itemId));
      const unit = side ? arr(side.units).find((u) => isObj(u) && u.itemId === c.itemId) : { itemId: c.itemId, ...(c.role ? { role: c.role } : {}) };
      if (!side) side = sides.find((x) => isObj(x) && x.key === c.side);
      if (unit.role === 'observer') continue;
      const fid = unitFaction(report, side, unit, itemFactions);
      if (!want(fid)) continue;
      let n = 0;
      for (const e of c.embarked) {
        if (!isObj(e) || !embarkCategoryOf(e.category)) continue;
        n += Math.min(num(e.aboard), num(e.lost) + num(e.withShip));
        if (!isObj(e.crew)) continue;
        addCrew(rowOf(fid), e);
        if (weigh) rowOf(fid).gear = (rowOf(fid).gear || 0) + Math.min(num(e.aboard), num(e.lost)) * weigh(e.category);
      }
      if (!n) continue;
      const row = rowOf(fid);
      row.vehicles += n;
      row.airWing = (row.airWing || 0) + n;
    }
    if (untyped) res.untypedReports += 1;
    for (const c of arr(report.civilians)) {
      if (!isObj(c)) continue;
      const n = num(c.casualties);
      if (!n) continue;
      const si = attackerIndex(report, c);
      const fids = [...(sideFids[si] || [])].filter((x) => x !== UNKNOWN_FACTION).sort();
      if (fids.length === 1) {
        if (want(fids[0])) rowOf(fids[0]).civilians += n;
      } else if (fids.length > 1) {
        if (only instanceof Set && !fids.some(want)) continue;
        const key = fids.join('|');
        if (!joint.has(key)) joint.set(key, { factionIds: fids, civilians: 0 });
        joint.get(key).civilians += n;
      } else if (want(UNKNOWN_FACTION)) {
        rowOf(UNKNOWN_FACTION).civilians += n;
      }
    }
  }

  // Ad ve sira: bugunku faction once (order, sonra ad), sonra silinmisler ada gore, en sonda belirsiz
  const current = new Map();
  arr(factions).filter(isObj).forEach((f, i) => {
    if (typeof f.id === 'string' && f.id) current.set(f.id, { name: typeof f.name === 'string' ? f.name : '', order: Number(f.order) || 0, i });
  });
  const cmp = (a, b) => String(a).localeCompare(String(b), locale);
  const nameOf = (fid) => {
    if (fid === UNKNOWN_FACTION) return { name: '', deleted: false, unknown: true };
    if (current.has(fid)) return { name: current.get(fid).name, deleted: false, unknown: false };
    return { name: reportNames.get(fid) || '', deleted: true, unknown: false };
  };
  const rank = (fid) => (fid === UNKNOWN_FACTION ? 2 : current.has(fid) ? 0 : 1);
  const order = (a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0) {
      const fa = current.get(a);
      const fb = current.get(b);
      return (fa.order - fb.order) || cmp(fa.name, fb.name) || (fa.i - fb.i);
    }
    return cmp(nameOf(a).name, nameOf(b).name) || cmp(a, b);
  };
  const outRows = [...rows.entries()]
    .filter(([, v]) => COLS.some((k) => v[k] > 0))
    .sort(([a], [b]) => order(a, b))
    .map(([fid, v]) => ({ factionId: fid, ...nameOf(fid), ...v }));
  const outJoint = [...joint.values()]
    .filter((j) => j.civilians > 0)
    .map((j) => {
      const ids = [...j.factionIds].sort(order);
      return { factionIds: ids, names: ids.map((id) => nameOf(id)), civilians: j.civilians };
    })
    .sort((a, b) => order(a.factionIds[0], b.factionIds[0]) || (a.factionIds.length - b.factionIds.length) || cmp(a.factionIds.join('|'), b.factionIds.join('|')));
  const totals = zero();
  for (const row of outRows) for (const k of COLS) totals[k] += row[k];
  // SPEC-v22 2.10: hava grubu payi yalniz varken yazilir (hava grupsuz bilanco bayt bayt eskisiyle ayni)
  for (const k of PARTS) {
    const n = outRows.reduce((sum, row) => sum + (row[k] || 0), 0);
    if (n) totals[k] = n;
  }
  for (const j of outJoint) totals.civilians += j.civilians;
  return { rows: outRows, joint: outJoint, totals, ...res };
}

// SPEC-v44 1.6: listeden dusen uygulanmis raporun kalan satiri: tarih, taraflar, sonuc ve kayip toplami. tallyReports bunu raporun kendisi
// gibi sayar (ayni opts ile ayni sonuc). Ikon, konum ve adim bilgisi tasimaz; acilamaz, yeniden simule edilemez
export function reportTotal(report, { factions = [], itemFactions = null } = {}) {
  const x = tallyReports([report], { factions, itemFactions });
  const joint = x.joint.map((j) => ({ factionIds: [...j.factionIds].sort(), civilians: j.civilians }));
  return {
    id: report.id, createdAt: report.createdAt, applied: true, ...(timeOf(report.appliedAt) === null ? {} : { appliedAt: report.appliedAt }),
    ...(report.mode === 'strike' ? { mode: 'strike' } : {}),
    ...(isoOf(report.gameDate) ? { gameDate: report.gameDate } : {}),
    summary: { outcome: (isObj(report.summary) && report.summary.outcome) || outcomeOf(report) || '' },
    sides: arr(report.sides).map((s) => ({
      key: s.key, ...(typeof s.label === 'string' && s.label ? { label: s.label } : {}),
      factions: arr(s.factions).filter(isObj).map((f) => ({ id: f.id, name: f.name })),
    })),
    notes: [], roundsLog: [],
    total: {
      rows: x.rows.map((r) => ({ factionId: r.factionId, ...Object.fromEntries([...COLS, ...PARTS].filter((k) => r[k] > 0).map((k) => [k, r[k]])) })),
      ...(joint.length ? { joint } : {}),
      ...(x.untypedReports ? { untyped: true } : {}),
    },
  };
}

// ---------------------------------------------------------------- bulten metni

const TEXT = {
  tr: {
    locale: 'tr-TR',
    head: (n) => `Çatışma bilançosu (${n} çatışma)`,
    headDate: (d, n) => `Çatışma bilançosu (${d}, ${n} çatışma)`,
    casualties: (n) => `${n} kayıp`,
    killed: (n) => `${n} ölü`,
    wounded: (n) => `${n} yaralı`,
    captured: (n) => `${n} esir`,
    untyped: (n) => `${n} türü ayrılmamış`,
    crew: (n) => `bunun ${n} kişisi araç, uçak ve gemi mürettebatı`,
    vehicles: (n) => `${n} araç kaybı`,
    airWing: (n) => `uçak gemisi hava grubundan ${n} hava aracı dahil`,
    civ: (n) => `Tahmini sivil kayıp: ${n}`,
    civBy: 'ateşin yol açtığı',
    joint: (names) => `${listJoin(names, 've')} (ortak)`,
    more: (n) => `ve ${n} taraf daha`,
    unknown: '(tarafı belirsiz)',
    deleted: (name) => (name ? `${name} (silinmiş)` : '(silinmiş taraf)'),
    none: 'Bu aralıkta uygulanmış çatışma yok.',
  },
  en: {
    locale: 'en-GB',
    head: (n, c) => `Casualty tally (${n} ${c === 1 ? 'battle' : 'battles'})`,
    headDate: (d, n, c) => `Casualty tally (${d}, ${n} ${c === 1 ? 'battle' : 'battles'})`,
    casualties: (n, c) => `${n} ${c === 1 ? 'casualty' : 'casualties'}`,
    killed: (n) => `${n} killed`,
    wounded: (n) => `${n} wounded`,
    captured: (n) => `${n} captured`,
    untyped: (n) => `${n} not broken down`,
    crew: (n) => `${n} of them vehicle, aircraft and ship crew`,
    vehicles: (n, c) => `${n} ${c === 1 ? 'vehicle' : 'vehicles'} lost`,
    airWing: (n) => `incl. ${n} carrier air wing aircraft`,
    civ: (n) => `Estimated civilian casualties: ${n}`,
    civBy: 'caused by fire from',
    joint: (names) => `${listJoin(names, 'and')} (joint)`,
    more: (n, c) => `and ${n} more ${c === 1 ? 'party' : 'parties'}`,
    unknown: '(no party)',
    deleted: (name) => (name ? `${name} (deleted)` : '(deleted party)'),
    none: 'No applied battles in this range.',
  },
};

function listJoin(names, word) {
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} ${word} ${names[names.length - 1]}`;
}

function displayName(n, L) {
  if (!n || n.unknown) return L.unknown;
  if (n.deleted) return L.deleted(n.name);
  return n.name || L.deleted('');
}

// Tek dilde paragraf: baslik, en cok k taraf satiri, sivil satiri (en cok k kirilim). Taraf adlari ek almaz.
function paragraph(tally, lang, k) {
  const L = TEXT[lang];
  const f = (n) => Number(n).toLocaleString(L.locale, { maximumFractionDigits: 0 });
  const c = tally.counted;
  const a = formatGameDate(tally.firstDate);
  const b = formatGameDate(tally.lastDate);
  const date = a && b ? (a === b ? a : `${a} - ${b}`) : (a || b);
  const lines = [date ? L.headDate(date, f(c), c) : L.head(f(c), c)];
  const rows = tally.rows.filter((r) => r.personnel > 0 || r.vehicles > 0);
  if (!c) return { text: `${lines[0]}\n${L.none}`, hidden: 0 };
  const shown = rows.slice(0, k);
  for (const r of shown) {
    const parts = [];
    if (r.personnel > 0) {
      const sub = [];
      if (r.killed) sub.push(L.killed(f(r.killed)));
      if (r.wounded) sub.push(L.wounded(f(r.wounded)));
      if (r.captured) sub.push(L.captured(f(r.captured)));
      if (r.untypedPersonnel) sub.push(L.untyped(f(r.untypedPersonnel)));
      if (r.crew > 0) sub.push(L.crew(f(r.crew)));
      parts.push(`${L.casualties(f(r.personnel), r.personnel)}${sub.length ? ` (${sub.join(', ')})` : ''}`);
    }
    // SPEC-v22 2.10: tanimli hava grubunun payi yalniz varken (hava grupsuz metin bayt bayt ayni)
    if (r.vehicles > 0) parts.push(`${L.vehicles(f(r.vehicles), r.vehicles)}${r.airWing > 0 ? ` (${L.airWing(f(r.airWing))})` : ''}`);
    lines.push(`${displayName(r, L)}: ${parts.join(', ')}`);
  }
  const hiddenRows = rows.length - shown.length;
  if (hiddenRows > 0) lines.push(L.more(f(hiddenRows), hiddenRows));
  const civ = [
    ...tally.rows.filter((r) => r.civilians > 0).map((r) => ({ name: displayName(r, L), n: r.civilians })),
    ...tally.joint.map((j) => ({ name: L.joint(j.names.map((x) => displayName(x, L))), n: j.civilians })),
  ];
  if (tally.totals.civilians > 0) {
    const by = civ.slice(0, k).map((x) => `${x.name} ${f(x.n)}`);
    const rest = civ.length - Math.min(k, civ.length);
    if (rest > 0) by.push(L.more(f(rest), rest));
    lines.push(by.length ? `${L.civ(f(tally.totals.civilians))} (${L.civBy}: ${by.join(', ')})` : L.civ(f(tally.totals.civilians)));
  }
  return { text: lines.join('\n'), hidden: hiddenRows };
}

// Paragraf butceye sigana kadar taraf satirlari sondan atilir ("ve N taraf daha"); en sonda joinBilingual'in kirpmasi
// yalniz emniyettir. Doner: butceye sigan en buyuk satir sayisi k.
function fitRows(tally, lang, budget) {
  const n = Math.max(tally.rows.length, tally.joint.length + tally.rows.length);
  const len = (k) => Array.from(paragraph(tally, lang, k).text).length;
  if (len(n) <= budget) return n;
  // en buyuk sigan k (ikili arama; satir eklemek metni uzatir)
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (len(mid) <= budget) lo = mid; else hi = mid - 1;
  }
  return lo;
}

// tallyText(tally, { max }) -> iki dilli tek metin: Turkce paragraf, bos satir, Ingilizce paragraf (SPEC-v15 2, K-3).
// Sayi bicimi her paragrafta kendi dilinde (tr-TR, en-GB), tarih formatGameDate (GG/AA/YYYY).
export function tallyText(tally, opts = {}) {
  const max = isObj(opts) && Number.isFinite(opts.max) && opts.max > 4 ? Math.floor(opts.max) : BULLETIN_TEXT_MAX;
  const t = isObj(tally) ? tally : tallyReports([]);
  const safe = { rows: arr(t.rows), joint: arr(t.joint), totals: isObj(t.totals) ? t.totals : zero(), counted: num(t.counted), firstDate: t.firstDate || null, lastDate: t.lastDate || null };
  const budget = paragraphBudget(max);
  // iki paragraf ayni sayida taraf gosterir (tek kutu, iki dil ayni bilgiyi tasir; inceleme R4-4): sigan k'lerin kucugu
  const k = Math.min(fitRows(safe, 'tr', budget), fitRows(safe, 'en', budget));
  return joinBilingual(paragraph(safe, 'tr', k).text, paragraph(safe, 'en', k).text, max);
}
