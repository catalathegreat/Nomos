// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Toprak degisince ekonomi (docs/SPEC-v46.md 2). Kural: ulke elinde
// tuttugu sabit noktalarin (land-points.js) toplamidir; savas, vergi ve zamanla degisen her sey bu toplamin ustunde carpan olarak kalir.
// - settleLand: applyOp her degisen islemden sonra cagirir: settleCountries'ten (katilan ulke, payi yazili eski taslaklar) sonra, taraflarin
//   ulkesine (followPlayers, settlePartyArmies) bakilmadan once. Yayindaki haritada (land-owner.js) el degistiren noktalar (veren, alan)
//   ciftlerine ayrilir, her cift icin shared/gov-share.js calisir. Geri al, ileri al, kayit noktasi ve yedek donusu buradan gecmez.
// - SPEC-v46 3: haritaya yeni cikan devlet ayni adimda tam kartla dogar (births): en buyuk payindan, karti olmayan ulkeden gelen toprak resmi
//   verisinden (ops-gov-setup.js setupCards, kurulum penceresiyle ayni yol); iliskileri ve adini tasiyan taraf da gelir.
// - gov:land: pencerelerin onizlemesi. landValue: ulkenin haritadaki topragina gore beklenen degerleri (GET gov-land), gov:remap: karti o
//   degerlere getirir.
// Yazilan her kart r.changed.govs'a girer. Butun sayilar oyun verisidir.
import { normalizeGov, normalizeLand, isGovKey, isStateKey, offMap } from '../shared/gov.js';
import { mixWeight, originWeight, looseLand } from '../shared/land-weights.js';
import { fitCard, landSize, warRelated } from '../shared/gov-share.js';
import { econView } from '../shared/econ-link.js';
import { worldInputs } from '../shared/world-inputs.js';
import { isAdmin } from '../shared/visibility.js';
import { borderBaseOf } from '../shared/border-base.js';
import { isProvinceCode, baseOwnerOf } from '../shared/admin1.js';
import { SHARE_PART_MAX, isShareNote, normalizeShares } from '../shared/share-entry.js';
import { FILL_CASH } from '../shared/gov-real.js';
import { sizeSource } from '../shared/land-row.js';
import { cardCurrencyCode, perUsd } from '../shared/fx.js';
import { fail, isObj, hasOwn, setTitle } from './ops-helpers.js';
import { nearOwner, geomHasPoint } from './country-at.js';
import { landPoints, provinceGeom } from './land-points.js';
import { publishedMap, ownerIn, pointOwners, changedBoxes, originsIn, foreignBoxes } from './land-owner.js';
import { heldList } from './land-occupied.js';
import { holdings, landParts, landReader, ofTotal, put, sourceRow, worth } from './land-held.js';
import { newRealCard, realData } from './gov-real.js';
import { putGov, govName, stampGov, govTarget, checkCaps } from './ops-gov.js';
import { passTies } from './gov-join.js';
import { writeShare, ledgerName } from './gov-share.js';
import { setupCards } from './ops-gov-setup.js';
import { fxOf } from './ops-fx.js';

const SMALL = 0.0005; // binde yarimdan kucuk fark sinir yuvarlamasidir, islenmez
const ALL = 0.9999; // butun topragi baskasinin altinda kalan ama haritada duran ulke: karti sifirlanmaz, oranlari yerinde kalir
const BOTH = [0, 1]; // 0 kisi, 1 para
const num = (v) => typeof v === 'number' && Number.isFinite(v);
const sumOf = (m) => [...m.values()].reduce((n, v) => n + v, 0);
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const cardOf = (s, id) => (isObj(s.govs) && hasOwn(s.govs, id) && isObj(s.govs[id]) ? { ...s.govs[id], id } : null);
const facilitiesOf = (s) => (s.items || []).filter((it) => it && it.type === 'marker' && isObj(it.economy) && it.economy.owner && it.geometry);
const isState = (it) => !!it && it.type === 'polygon' && it.kind === 'state';

// Kartlarin topragi: { [ulke]: { [koken]: [kn, kg] } } taslagi; islemin sonunda degisenler yazilir
function weightsOf(before) {
  const rows = new Map();
  const of = (id) => { if (!rows.has(id)) { const c = cardOf(before, id); rows.set(id, { ...((c && c.land) || {}) }); } return rows.get(id); };
  return { rows, of, k: (id) => (o) => originWeight({ id, land: of(id) }, o) };
}

// Islemin dokundugu ulke ve devletler
function touched(s, r, before) {
  const layers = r.changed.layers;
  const codes = [...r.changed.countries].filter((c) => !isProvinceCode(c));
  const ids = new Set();
  for (const list of [before.items, s.items]) for (const it of list) if (isState(it) && (r.changed.items.has(it.id) || layers.has(it.layerId))) ids.add(it.id);
  if (layers.size) for (const set of [before.countries, s.countries]) for (const [c, ov] of Object.entries(set)) if (!isProvinceCode(c) && layers.has(ov.layerId)) codes.push(c);
  return [...new Set([...codes, ...ids])];
}

// Tesisin, sahibinin topragina bagli oldugu nokta: kendi yeri ya da (denizdeyse) sahibinin en yakin kiyisi. Baska ulkenin topragindaysa null
function groundOf(owner, it) {
  const [x, y] = it.geometry.coordinates;
  const here = owner(x, y);
  if (here) return here === it.economy.owner ? [x, y] : null;
  return nearOwner((a, b) => (owner(a, b) === it.economy.owner ? [a, b] : ''), x, y) || null;
}

// El degistiren noktalar: Map('veren|alan' -> { from, into, by: Map(koken -> [kisi, $]), items })
// joined(sahip): bu islemde baska ulkeye katilanin tesisi artik onundur
function movement(s, m0, m1, boxes, joined) {
  const pairs = new Map();
  const at = (from, into) => {
    const key = `${from}|${into}`;
    if (!pairs.has(key)) pairs.set(key, { from, into, by: new Map(), items: [] });
    return pairs.get(key);
  };
  const inside = (x, y) => boxes.some((b) => x >= b[0] && x <= b[2] && y >= b[1] && y <= b[3]);
  for (const o of originsIn(boxes, m1.base)) {
    const p = landPoints(o, m1.base);
    if (!p) continue;
    const [was, now] = [ownerIn(m0, p.box), ownerIn(m1, p.box)];
    for (let i = 0; i < p.x.length; i++) {
      const [x, y] = [p.x[i], p.y[i]];
      if (!inside(x, y)) continue;
      const [a, b] = [was(x, y), now(x, y)];
      if (a !== b) put(at(a, b).by, o, [p.n[i] * p.total[0], p.g[i] * p.total[1]]);
    }
  }
  const [was, now] = [ownerIn(m0), ownerIn(m1)];
  for (const it of facilitiesOf(s)) {
    const [x, y] = it.geometry.coordinates;
    if (!boxes.some((b) => x >= b[0] - 0.5 && x <= b[2] + 0.5 && y >= b[1] - 0.5 && y <= b[3] + 0.5)) continue;
    const ground = groundOf((a, b) => joined(was(a, b)), it);
    const [a, b] = ground ? [was(...ground), now(...ground)] : ['', ''];
    if (a && b && a !== b) at(a, b).items.push(it.id);
  }
  return { pairs, at };
}

const shownSizes = (s, card) => { const { econ } = econView(card, { fx: fxOf(s), gameDate: s.settings.gameDate, state: s }).card; return ['population', 'gdp'].map((k) => (econ && num(econ[k]) ? econ[k] : null)); };
// Kartin buyuklukleri verilen katina gelir (kisi, para); oranlar ve dereceler yerinde
function scaled(s, card, [people, money]) {
  const [population, gdp] = shownSizes(s, card);
  const next = fitCard(card, { population: population * people, gdp: gdp && gdp * money }, { fx: fxOf(s), gameDate: s.settings.gameDate, state: s, world: worldInputs(s).of(card.id) });
  const loans = (card.loans || []).map((l) => ({ ...l, amount: Number((l.amount * money).toFixed(2)) })).filter((l) => l.amount > 0);
  const { loans: _l, ...rest } = next; // eslint-disable-line no-unused-vars
  return { ...rest, id: card.id, ...(loans.length ? { loans } : {}) };
}

// Haritadan kalkmis ulkenin kartinin karsiligi olan toprak: kalktigi gun elinde tuttugu. Kendi topraginin gerisi (devletin, baska ulkenin
// elindeydi ya da sahipsizdi) kalkarken kendi kodundaki satira yazilir; baska kokenler state'teki sinirindan okunur
function coveredBy(id, card, state) {
  const own = landPoints(id);
  const out = own ? looseLand(card).map((v, i) => (1 - v) * own.total[i]) : [0, 0];
  const { geometry: geom } = state.countries[id] || {};
  const base = borderBaseOf(state.settings);
  for (const o of geom ? originsIn(foreignBoxes(id, { geom }, state.settings), base) : []) {
    const p = o === id ? null : landPoints(o, base);
    for (let i = 0; p && i < p.x.length; i++) if (geomHasPoint(geom, p.x[i], p.y[i])) BOTH.forEach((k) => { out[k] += (k ? p.g : p.n)[i] * p.total[k] * originWeight(card, o)[k]; });
  }
  return out;
}

// Payi yazili devir (eski taslak) gizli ulkenin kartini kendi payiyla degistirdi: kart siniri icin ikinci kez olceklenmez. Kendi topragindan
// giden kisim satirina yazilir, yoksa ulke haritaya donunce ayni pay bir kez daha dusulurdu
function reshaped(s, r, before, id) {
  const card = cardOf(s, id);
  const p = card && !isStateKey(id) ? landPoints(id) : null;
  const [a, b] = [before, s].map((x) => (x.countries[id] || {}).geometry);
  if (!p || a === b) return;
  const inside = (geom, i) => !geom || geomHasPoint(geom, p.x[i], p.y[i]);
  const lost = [0, 0];
  for (let i = 0; i < p.x.length; i++) if (inside(a, i) && !inside(b, i)) { lost[0] += p.n[i]; lost[1] += p.g[i]; }
  if (lost.every((v) => v < SMALL)) return;
  const free = looseLand(card);
  putGov(s, id, stampGov(card, normalizeGov({ ...card, land: { ...card.land, [id]: lost.map((v, i) => Math.min(1, free[i] + v)) } }, id), Date.now()));
  r.changed.govs.add(id);
}

// Haritada olmayan ulkenin (gizli ulke, yayindan cekilmis devlet) siniri degisti: karti yeni topragina gore olceklenir, haritaya oyle doner
function reshape(s, r, before, id) {
  const card = cardOf(s, id);
  if (card && !isStateKey(id)) {
    if ((before.countries[id] || {}).geometry === (s.countries[id] || {}).geometry) return;
    const [a, b] = [before, s].map((x) => coveredBy(id, card, x));
    const by = b.map((v, i) => (a[i] > 0 && v > 0 ? v / a[i] : 1));
    if (by.every((v) => Math.abs(v - 1) < SMALL)) return;
    putGov(s, id, stampGov(card, normalizeGov(scaled(s, card, by), id), Date.now()));
    r.changed.govs.add(id);
    return;
  }
  const [a, b] = [before, s].map((x) => x.items.find((it) => it.id === id));
  if (!card || !card.land || !a || !b || !isState(a) || a.geometry === b.geometry) return;
  const [was, now] = [before, s].map((x) => holdings(publishedMap(x, id), x.settings).of(id));
  const k = (o) => originWeight(card, o);
  const [w0, w1] = [worth(was, k), worth(now, k)];
  if (!w0.every((v) => v > 0)) return;
  const land = now.size ? Object.fromEntries([...now.keys()].sort().map((o) => [o, k(o)])) : card.land;
  putGov(s, id, stampGov(card, normalizeGov({ ...scaled(s, card, w1.map((v, i) => Math.max(1 - ALL, v / w0[i]))), land }, id), Date.now()));
  r.changed.govs.add(id);
}

// ---------------------------------------------------------------- islem

// desk false: delege kendi cizimini duzenledi; ulke durumlari yalniz Kriz Masasinin adimiyla oynar. Harita degisikligi yerindedir: hesap
// beklenmedik bir hatayla durursa yarim kalmaz, ulke durumlari islemden onceki gibi kalir ve masaya soylenir
export function settleLand(s, r, before, opts = {}) {
  const was = { govs: isObj(s.govs) ? { ...s.govs } : s.govs, items: s.items, factions: s.factions, settings: s.settings };
  const { countries } = s;
  try {
    const under = opts.desk === false || (r.land && r.land.hold === true) ? null : sleepers(s, r, before);
    if (under) settleAwake(s, r, before, { ...opts, under }); else settle(s, r, before, opts);
  } catch (e) {
    console.error('[toprak] ülke durumları paylaşılamadı / the country statuses could not be shared', e);
    s.countries = countries;
    for (const [k, v] of Object.entries(was)) if (v === undefined) delete s[k]; else s[k] = v;
    r.data = { ...r.data, shared: undefined, born: undefined, shareFailed: [...((r.data && r.data.shareFailed) || []), { from: '', into: '' }] };
  }
}
// Haritadan kaldirilmis (islemden once de sonra da gizli) ama taslagi simdi yayinlanan kartli ulkeler. Topraginin cogu baskasinda olan (birlesmis
// ya da ustune yerlesilmis) ulke ve payi yazili eski devrin taraflari haric: onlar reshape ve reshaped ile. Yoksa null
function sleepers(s, r, before) {
  const geom = (x, id) => (x.countries[id] || {}).geometry;
  const bound = new Set(((r.land && r.land.done) || []).flatMap((d) => [d.from, d.into]));
  const ids = [...r.changed.countries].filter((id) => !isProvinceCode(id) && !bound.has(id) && cardOf(s, id) && offMap(s, id) && offMap(before, id) && geom(before, id) !== geom(s, id));
  if (!ids.length || borderBaseOf(before.settings) !== borderBaseOf(s.settings)) return null;
  const under = new Set(ids);
  for (const x of [before, s]) {
    const base = borderBaseOf(x.settings);
    const [map, now] = [publishedMap(x), publishedMap({ ...x, countries: awake(x.countries, ids) })];
    const owner = ownerIn(map);
    for (const id of ids) {
      const shape = now.shape(id);
      let [all, taken] = [0, 0];
      for (const o of shape ? originsIn([...foreignBoxes(id, shape, x.settings), ...(landPoints(id, base) ? [landPoints(id, base).box] : [])], base) : []) {
        const p = landPoints(o, base);
        for (let i = 0; p && i < p.x.length; i++) if (geomHasPoint(shape.geom, p.x[i], p.y[i])) { const w = p.n[i] * p.total[0]; all += w; if (owner(p.x[i], p.y[i])) taken += w; }
      }
      if (!(all > 0) || taken > 0.01 * all) under.delete(id);
    }
  }
  return under.size ? under : null;
}
const awake = (countries, ids) => ({ ...countries, ...Object.fromEntries([...ids].map((id) => [id, { ...countries[id], hidden: false }])) });
// SPEC-v49: taslak yayinlanirken haritada olmayan ulke de verdigini verir, aldigini alir: pay, once yayinlanip sonra kaldirilmis gibi hesaplanir.
// Ulke uc adimda, kendi kurallariyla: haritada sayilir, yayin islenir, yeniden kaldirilir. Harita kaydina hicbir sey yazilmaz
function settleAwake(s, r, before, opts) {
  const { under } = opts;
  const [real, land] = [s.countries, r.land];
  const start = awake(before.countries, under);
  const step = (fn) => { const { data } = r; r.land = { done: [], notes: [] }; fn(); r.data = data; r.land = land; };
  try {
    step(() => settle({ ...s, countries: start, items: before.items, layers: before.layers }, r, before, { under }));
    s.countries = awake(real, under);
    settle(s, r, { ...before, countries: start, govs: { ...before.govs, ...s.govs } }, opts);
    const shown = { ...s, govs: { ...s.govs } };
    s.countries = real;
    step(() => settle(s, r, shown, { under }));
  } finally { s.countries = real; r.land = land; }
}
function settle(s, r, before, { desk = true, under = null }) {
  const { done, notes, hold: asked } = r.land || { done: [], notes: [] };
  const hold = asked === true || !desk; // masa bu adimda ulke durumlari oynamasin dedi
  const states = (hold ? [] : s.items).filter((it) => isState(it) && !cardOf(s, it.id)); // kartsiz devlet bu islemle haritaya cikmis olabilir
  if (!Object.keys(s.govs || {}).length && !facilitiesOf(s).length && !states.length && !(isObj(s.settings) && s.settings.ties && !hold)) return; // yaptirim, ulke durumu hic yokken de gecer (passTies)
  if (borderBaseOf(before.settings) !== borderBaseOf(s.settings)) return; // sinir verisi degisti, toprak degil
  const ids = touched(s, r, before);
  if (!ids.length) return;
  const [m0, m1] = [publishedMap(before, '', under), publishedMap(s, '', under)];
  const settled = new Set(done.filter((d) => !d.join).flatMap((d) => [d.from, d.into]));
  if (!hold) for (const id of ids) if (!m0.shape(id) && !m1.shape(id)) (settled.has(id) ? reshaped : reshape)(s, r, before, id);
  const boxes = changedBoxes(m0, m1, ids);
  if (!boxes.length) return;
  const { pairs, at } = movement(s, m0, m1, boxes, (id) => done.reduce((x, d) => (d.join && d.from === x ? d.into : x), id));
  if (!pairs.size) return;

  const book = holdings(m0, before.settings);
  const births = new Set(states.map((it) => it.id).filter((id) => m1.shape(id) && !(m0.shape(id) && book.of(id).size))); // denizde duran devlet karaya tasininca da
  const land = weightsOf(before);
  const dirty = new Set();
  // bu islemle haritadan kalkan ulkelerin, kalkmadan once elinde tuttugu kendi topragi
  const leaving = Object.keys(s.govs || {}).filter((id) => !isStateKey(id) && cardOf(s, id) && offMap(s, id) && !offMap(before, id) && landPoints(id))
    .map((id) => [id, ofTotal(id, book.of(id).get(id) || [0, 0])]);
  // Haritada olmayan (birlesen, gizlenen ulke; silinen ya da yayindan cekilen devlet) kartini oldugu gibi tutar; donunce buyuklugu gelen topraktir
  const here = (id) => (isStateKey(id) ? !!m1.shape(id) : !offMap(s, id));
  const back = (id) => here(id) && (isStateKey(id) ? !m0.shape(id) : offMap(before, id));
  // SPEC-v48 B2: butun topragi tek ulkeye gecen ulkenin yaptirimi, pencere birlesme kaydi yazmadiysa da gecer: yeni ulkeye giren oteki kartli
  // ulke, taslaktan sonra konan yaptirim. Kutu kapaliysa gecmez; silinen devletin yaptirimi yalniz topragindan dogan yeni ulkeye gecer
  for (const p of hold ? [] : pairs.values()) {
    if (!p.from || !p.into || here(p.from) || !(isStateKey(p.from) ? isStateKey(p.into) && back(p.into) : p.by.has(p.from))) continue;
    if ([...pairs.values()].some((q) => q.from === p.from && q !== p) || notes.some((x) => x.from === p.from && x.want && x.want.every((v) => v === 0))) continue;
    passTies(s, r, p.from, p.into);
  }
  const items = () => new Map(facilitiesOf(s).map((it) => [it.id, it.economy.owner]));

  // Gelen parca alanin defterine ve koken agirligina yazilir. had, got: alanin onceki ve gelen degeri; bilinmiyorsa verenin kati tasinir
  const absorb = (into, by, kf, had, got) => {
    const all = worth(book.of(into), land.k(into));
    const all0 = worth(by, kf);
    const rows = land.of(into);
    // kendi topragindan hicbir yeri kalmamis ulkeye o toprak donuyor: elindeki baska kokenlerin kati yeni olcege gore yazilir
    const home = by.get(into);
    if (home && had && got && !book.of(into).has(into)) for (const o of book.of(into).keys()) {
      rows[o] = originWeight({ id: into, land: rows }, o).map((v, i) => {
        const level = all0[i] > 0 && home[i] > 0 ? (got[i] * kf(into)[i]) / all0[i] : 0;
        return level > 0 && had[i] > 0 && all[i] > 0 ? Number(clamp((v * had[i]) / all[i] / level, 1e-9, 1e9).toPrecision(9)) : v;
      });
    }
    for (const [o, w] of by) {
      if (o === into) continue;
      const old = book.of(into).get(o) || [0, 0];
      const k0 = originWeight({ id: into, land: rows }, o);
      const own = by.get(into);
      const early = Array.isArray(rows[o]) && !book.of(into).has(o); // degeri toprak gelmeden yazilmis (birlesme hemen, sinir yayinla)
      rows[o] = BOTH.map((i) => {
        if (!(w[i] > 0)) return k0[i];
        const value = got && all0[i] > 0 ? (got[i] * w[i] * kf(o)[i]) / all0[i] : 0;
        if (!value && early) return k0[i];
        if (had && num(had[i]) && had[i] > 0 && all[i] > 0) return mixWeight({ had: had[i], all: all[i], old: [old[i], k0[i]], weight: w[i], got: value });
        // olcecek kendi degeri yok (yeni devlet, haritaya donen ulke): gelen kendi topragina gore, o da yoksa verendeki katiyla
        return own && own[i] > 0 && kf(into)[i] > 0 ? Number(clamp(kf(o)[i] / kf(into)[i], 1e-9, 1e9).toPrecision(9)) : mixWeight({ had: 1, all: 1, old: [old[i], k0[i]], weight: w[i], got: w[i] * kf(o)[i] });
      });
    }
    dirty.add(into);
  };

  // islemin kendi yazdiklari: katilan ulkenin butun topragi kalanindir; payi yazili eski devirde iki tarafin payi o kayitta
  for (const d of done) {
    if (d.join) {
      const all = new Map(book.of(d.from));
      absorb(d.into, all, land.k(d.from), d.had, d.got);
      book.move(d.from, d.into, all);
      for (const [key, p] of [...pairs]) {
        if (p.from !== d.from) continue;
        pairs.delete(key);
        // kalanin siniri onu henuz almadi (yayinla gelecek) ya da hic almiyor: degeri birlesmeyle kartta, kaybedilmis degil
        if (p.into === d.into || !p.into) continue;
        const q = at(d.into, p.into);
        for (const [o, w] of p.by) put(q.by, o, w);
        q.items.push(...p.items);
      }
      continue;
    }
    const p = pairs.get(`${d.from}|${d.into}`);
    if (p && cardOf(s, d.into) && 'got' in d) { absorb(d.into, p.by, land.k(d.from), d.had, d.got); dirty.add(d.from); }
    if (p) book.move(d.from, d.into, p.by);
  }
  for (const [key, p] of [...pairs]) if (settled.has(p.from) || settled.has(p.into)) pairs.delete(key);

  const note = (key, v) => { r.data = { ...r.data, [key]: [...((r.data && r.data[key]) || []), v] }; };
  const write = (p, entry, opts = {}) => { // sinir, ulke durumu yuzunden dusmez
    const names = { from: p.from ? ledgerName(isStateKey(p.from) && !s.items.some((it) => it.id === p.from) ? before : s, p.from) : '', into: p.into ? ledgerName(s, p.into) : '' };
    try {
      const times = opts.giver ? Math.max(entry.share || 0, entry.money || 0) : 0;
      if (times > 1) { // ulkenin kartta kalan degerinden buyuk parca (topraginin cogu sahipsizdi): hesap karti o kadar buyutulur
        entry = { ...entry, share: entry.share / times, money: entry.money / times };
        opts = { ...opts, giver: scaled(s, opts.giver, [times, times]) };
      }
      const x = writeShare(s, r, { from: p.from, into: p.into, share: 0, ...entry }, { note: names, ...opts });
      if (x) {
        const { population, gdp } = x.plan.moved;
        note('shared', { ...x.out, ...(population ? { population } : {}), ...(gdp ? { gdp } : {}) });
      }
      return x;
    } catch (e) {
      if (!e || typeof e.messageEn !== 'string') throw e;
      note('shareFailed', { from: p.from, into: p.into });
      return null;
    }
  };

  // Karti olmayan ya da sahipsiz toprak: deger kokenin kartindan (varsa) ya da resmi verisinden okunur, o kart degismez. shares: koken -> [kisi, para]
  // Karti olmayan yeni devlet, degeri kokenin kartindan gelen ilk parcadan dogar
  const claim = (p, list) => {
    if (hold) list = list.map(([o, giver]) => [o, giver, [0, 0]]);
    const fx = fxOf(s);
    for (const [o, giver, share] of list) {
      const card = cardOf(s, p.into);
      const born = !card && births.has(p.into) && !!giver;
      if (!card && !born) continue;
      const by = new Map([[o, p.by.get(o)]]);
      const x = share.some((v) => v > 0) ? write(p, { share: share[0], money: share[1], ...(born ? { born } : {}) }, { giver: giver || newRealCard(realData(o), { currency: cardCurrencyCode(card, fx), fx }).card }) : null;
      if (born && !x) continue;
      absorb(p.into, by, () => [1, 1], x ? x.plan.had : valueOf(card), x ? x.plan.got : [0, 0]);
      book.move('', p.into, by);
    }
  };
  const valueOf = (card) => { const v = econView(card, { fx: fxOf(s), gameDate: s.settings.gameDate, state: s }); return [num(v.card.econ && v.card.econ.population) ? v.card.econ.population : null, landSize(v)]; };

  const loosen = (by) => { // degeri karttan dustu, hicbir karta yazilmadi
    for (const [o, w] of by) {
      if (!cardOf(s, o) || offMap(s, o)) continue;
      const free = looseLand({ id: o, land: land.of(o) });
      land.of(o)[o] = ofTotal(o, w).map((v, i) => Math.min(1, free[i] + v));
      dirty.add(o);
    }
  };
  // Sahipsiz payin sahiplenilen kismi kayittan duser. Doner: duserken [kisi, para] (kokenin butunune gore)
  const unloose = (o, w) => {
    const free = looseLand({ id: o, land: land.of(o) });
    const take = ofTotal(o, w).map((v, i) => Math.min(v, free[i]));
    if (take.some((v) => v > 0)) { land.of(o)[o] = free.map((v, i) => v - take[i]); dirty.add(o); }
    return take;
  };
  const open = (p) => {
    const kept = notes.some((x) => x.from === p.from && x.into === p.into && x.want && x.want.every((v) => v === 0)); // SPEC-v48 B2: karti olmayan veren icin de "paylaşılmasın" denebilir
    if (hold || kept) { claim(p, [...p.by].map(([o]) => [o, null, [0, 0]])); return; } // sahipsiz toprak sahiplenildi: yalniz sahipsiz kalirken karttan dusulmus deger geri gelir
    claim(p, [...p.by].map(([o, w]) => {
      const card = cardOf(s, o);
      if (!card) return [o, null, realData(o) ? ofTotal(o, w) : [0, 0]];
      if (offMap(s, o)) { const all = covered(o); return [o, card, w.map((v, i) => (all[i] > 0 ? v / all[i] : 0))]; }
      const take = unloose(o, w);
      const all = worth(book.of(o), land.k(o));
      return [o, card, take.map((v, i) => (all[i] > 0 ? (v * landPoints(o).total[i]) / all[i] : 0))];
    }));
  };

  const covered = (id) => coveredBy(id, { id, land: land.of(id) }, before);
  // Ulkenin siniri icinde kalan ama haritada baskasinin sayilan toprak
  const overlap = (id) => {
    const geom = m1.shape(id).geom;
    const p = landPoints(id, m1.base);
    const now = ownerIn(m1, p ? p.box : undefined);
    const out = [0, 0];
    for (let i = 0; p && i < p.x.length; i++) if (geomHasPoint(geom, p.x[i], p.y[i]) && now(p.x[i], p.y[i]) !== id) { out[0] += p.n[i] * p.total[0]; out[1] += p.g[i] * p.total[1]; }
    return out;
  };
  const resize = (id, by) => {
    if (by.every((v) => Math.abs(v - 1) < SMALL)) return;
    const card = cardOf(s, id);
    putGov(s, id, stampGov(card, normalizeGov(scaled(s, card, by.map((v) => Math.max(1 - ALL, v))), id), Date.now()));
    r.changed.govs.add(id);
  };

  // Yayinlanan devletin karti masanin elinden: buyuklukleri toprakla gelmez, yalniz veren azalir. Toprakla dogmus kartta koken satiri vardir
  const byHand = new Set([...pairs.values()].map((p) => p.into).filter((id) => isStateKey(id) && back(id) && cardOf(s, id) && !cardOf(s, id).land));
  const own = (id) => byHand.has(id);
  // Haritadan kalkan verenin topragi birkac ulkeye donuyorsa paylar sirayla, kalandan verilir ve sonuncusu artani alir (SPEC-v47 A1): her pay
  // butun karttan alinsaydi, evine donen toprak alanin yapisiyla ayrildigi icin kasa ile borcun bir kismi yok olur ya da iki kez sayilirdi
  const ghosts = new Map(); // veren -> { by: bugun dagitilmamis topragi, all: butun topraginin degeri, heirs: alan -> aldigi deger, left: kalan karti }
  const run = (p) => {
    const { from, into, by } = p;
    const gone = !!from && !here(from);
    const held = into ? worth(book.of(into), land.k(into)) : [0, 0];
    const speck = !into || worth(by, () => [1, 1]).every((v, i) => v < SMALL * held[i]); // alanin topraginin yaninda sinir kirintisi
    if (into && own(into) && (!from || !cardOf(s, from))) { book.move('', into, by); return; }
    if (!from) { if (!speck) open(p); return; }
    const card = cardOf(s, from);
    // karti topragiyla gelmemis devlet: topragin degeri ya eski ulkesinden hic dusulmedi ya da sahipsiz payinda duruyor (looseLand)
    const apart = isStateKey(from) && (!card || (gone && !card.land));
    if (!into) {
      if (card && gone && (card.land || !isStateKey(from))) loosen([...by].filter(([o]) => o !== from)); // silinen ya da gizlenen ulkenin baska kokenden topragi sahipsiz kaldi: degeri geldigi ulkenin kaydinda bekler
      if (!card || gone) return;
    } else if (!card || apart) {
      if (!speck) open(p);
      const owners = items();
      const moved = hold ? [] : p.items.filter((id) => owners.get(id) === from);
      if (moved.length) write(p, { items: moved });
      return;
    }
    const kf = land.k(from);
    const ghost = gone && into ? ghosts.get(from) || { by: new Map(book.of(from)), all: worth(book.of(from), kf)[1], heirs: new Map(), left: null } : null;
    const all = worth(ghost ? ghost.by : book.of(from), kf);
    const gives = worth(by, kf);
    if (ghost) {
      ghosts.set(from, ghost);
      for (const [o, w] of by) put(ghost.by, o, w.map((v) => -v));
    }
    const auto = BOTH.map((i) => (all[i] > 0 ? Math.min(1, gives[i] / all[i]) : 0));
    const mine = notes.filter((x) => x.from === from && x.into === into);
    const keep = new Set(mine.flatMap((x) => x.keep || []));
    const owners = items();
    const moved = into && !hold ? p.items.filter((id) => owners.get(id) === from && !keep.has(id)) : [];
    // masa payi elle degistirdiyse: ayni parcaysa onun payi, baska parcalar da varsa farki
    const set = mine.filter((x) => x.want);
    const sum = (k, i) => set.reduce((n, x) => n + x[k][i], 0);
    const want = auto.map((v, i) => (hold ? 0 : !set.length ? v : Math.abs(v - sum('was', i)) < Math.max(0.002, 0.02 * v) ? sum('want', i) : v + sum('want', i) - sum('was', i)));
    const top = gone ? 1 : set.length ? SHARE_PART_MAX : ALL;
    const [share, money] = want.map((v) => clamp(v, 0, top));
    // haritada duran ama hicbir yeri elinde olmayan ulke (topragi geri alinmadan haritaya getirilmis): eski karti gelen toprakla yeniden olculur
    const empty = !!into && !isStateKey(into) && !p.fresh && !!landPoints(into) && BOTH.every((i) => held[i] < 0.001 * landPoints(into).total[i]);
    const first = !!into && !cardOf(s, into);
    const born = first && births.has(into) && !book.of(into).size;
    const tiny = auto.every((v) => v < SMALL) && speck;
    if (tiny && !set.length && !moved.length) return;
    const whole = gone && born && share > 0.999;
    const last = !!ghost && !set.length && auto.every((v) => v > 1 - 1e-6); // kalanin hepsi: evine donuyor olsa da artan kasa ve borcla
    const mineTo = by.get(into);
    const shock = !!into && !gone && !hold && (mine.map((x) => x.shock).find((x) => typeof x === 'boolean') ?? warRelated(s, from, into));
    const entry = { share: whole || last ? 1 : share, money: whole || last ? 1 : money, ...(shock ? { shock } : {}), ...(born ? { born } : {}), ...(whole ? { whole } : {}), ...(gone ? { stay: true } : {}),
      ...(moved.length || whole ? { items: whole ? [...owners].filter(([id, o]) => o === from && !keep.has(id)).map(([id]) => id) : moved } : {}),
      ...(mineTo && !last ? { home: BOTH.map((i) => (gives[i] > 0 ? ([share, money][i] * mineTo[i] * kf(into)[i]) / gives[i] : 0)) } : {}), ...(p.fresh || empty ? { fresh: true } : {}) };
    if (into && own(into)) {
      if (!gone && write({ from, into: '' }, { share, money, ...(shock ? { shock } : {}) })) loosen(by);
      if (moved.length) write(p, { items: moved });
      book.move(gone ? '' : from, into, by);
      dirty.add(from);
      return;
    }
    const x = share > 0 || money > 0 || entry.items ? write(p, entry, ghost && ghost.left ? { left: ghost.left } : {}) : null;
    if (ghost && x && x.plan.left) ghost.left = x.plan.left;
    if (ghost && x && x.plan.money && x.plan.receiver) ghost.heirs.set(into, (ghost.heirs.get(into) || 0) + gives[1]);
    if (into && cardOf(s, into)) absorb(into, by, kf, x ? x.plan.had : valueOf(cardOf(s, into)), x ? x.plan.got : [0, 0]);
    if (x && !(into && cardOf(s, into))) loosen(by);
    book.move(gone ? '' : from, into, by);
    dirty.add(from);
  };

  // haritaya donen ulke: karti kalktigi gunden kalma; topragini baska kartlardan geri aliyorsa buyuklukleri gelen paydir
  const list = [...pairs.values()];
  const returned = [];
  const size = (p) => worth(p.by, () => [1, 1])[0];
  for (const id of new Set(list.map((p) => p.into).filter((x) => x && back(x) && cardOf(s, x) && !own(x)))) {
    const mine = list.filter((p) => p.into === id).sort((a, b) => size(b) - size(a));
    const paid = mine.filter((p) => p.from && cardOf(s, p.from) && worth(p.by, land.k(p.from)).some((v, i) => v > 1e-6 * worth(p.by, () => [1, 1])[i]));
    const rest = new Map();
    for (const p of mine) { if (!paid.includes(p)) { for (const [o, w] of p.by) put(rest, o, w); list.splice(list.indexOf(p), 1); } }
    const frozen = cardOf(s, id);
    const kf = land.k(id);
    const all = covered(id);
    const part = worth(rest, kf).map((v, i) => (all[i] > 0 ? v / all[i] : 0));
    if (paid.length) {
      paid[0].fresh = true;
      for (const p of paid) { run(p); list.splice(list.indexOf(p), 1); }
      if (isStateKey(id)) { open({ from: '', into: id, by: rest }); continue; } // devlet topragiyla yeniden kurulur
      const x = part.some((v) => v > 0) && write({ from: '', into: id }, { share: part[0], money: part[1] }, { giver: frozen });
      if (x) absorb(id, rest, kf, x.plan.had, x.plan.got);
    } else if (!isStateKey(id)) {
      // siniri kalktigi gunkunden baska donuyor; baskasinin elinde duran kendi topragi (geri alinmadan getirilen ulke) kartinda kalir
      const still = overlap(id);
      resize(id, part.map((v, i) => (v >= 1 || !(all[i] > 0) ? v || 1 : Math.min(1, v + still[i] / all[i]))));
    }
    for (const [o, w] of rest) if (o !== id && cardOf(s, o) && !offMap(s, o)) unloose(o, w);
    book.move('', id, rest);
    if (!isStateKey(id) && landPoints(id)) returned.push(id);
  }
  // SPEC-v46 3.1: haritaya cikan devlet kartiyla dogar: en buyuk payindan, oteki paylar ona eklenir
  for (const id of births) {
    // masa "ülke durumu paylaşılmasın" dedi: devlet kartsiz kalir, sonra "Gerçek veri" ile kurulabilir
    if (notes.some((x) => x.into === id && x.want && x.want.every((v) => v === 0))) { births.delete(id); continue; }
    const raw = new Map(); // karti olmayan ulkenin topragi: deger resmi verisinden
    const mine = [];
    for (const p of list.filter((x) => x.into === id)) {
      list.splice(list.indexOf(p), 1);
      mine.push(p);
      if (p.from && cardOf(s, p.from)) continue;
      for (const [o, w] of p.by) {
        const card = cardOf(s, o);
        if (!card || (p.from && !isStateKey(p.from))) { if (card) unloose(o, w); put(raw, o, w); p.by.delete(o); continue; }
        if (offMap(s, o)) continue;
        // sahipsiz payi asan kisim bugune dek ulkenin kartinda sayiliyordu: oradan gecer
        const free = looseLand({ id: o, land: land.of(o) });
        const rest = w.map((v, i) => Math.max(0, v - free[i] * landPoints(o).total[i]));
        if (rest[0] < 0.02 * w[0]) continue;
        if (rest[0] > 0.98 * w[0]) p.by.delete(o); else p.by.set(o, w.map((v, i) => v - rest[i]));
        const by = new Map([[o, rest]]);
        book.move('', o, by);
        mine.push({ from: o, into: id, by, items: [] });
      }
    }
    const row = sourceRow(id, raw);
    mine.sort((a, b) => size(b) - size(a));
    if (row && worth(raw)[0] >= Math.max(0, ...mine.map(size))) {
      try {
        setupCards(s, r, { rows: [{ id, kind: 'real', row, home: row.from[0], fill: [...FILL_CASH], party: '' }] });
        for (const [o, w] of raw) { land.of(id)[o] = [1, 1]; book.move('', id, new Map([[o, w]])); }
        raw.clear();
        dirty.add(id);
      } catch (e) {
        if (!e || typeof e.messageEn !== 'string') throw e;
        note('shareFailed', { from: '', into: id });
      }
    }
    for (const p of mine) if (p.by.size || p.items.length) run(p);
    if (raw.size) claim({ from: '', into: id, by: raw }, [...raw].map(([o, w]) => [o, null, realData(o) ? ofTotal(o, w) : [0, 0]]));
  }
  // kartsiz ya da sahipsiz toprak, kartli paylardan sonra
  const carded = (p) => Number(!!p.from && !!cardOf(s, p.from));
  for (const p of list.sort((a, b) => carded(b) - carded(a) || size(b) - size(a))) run(p);

  // Silinen ulkenin verdigi borclar: kasasi ve borcu mirasciya gecti, alacagi da onundur. Topraginin cogu dagitildiysa en cok alan yeni alacaklidir;
  // borclu oysa borc kapanir (kendine borcu olmaz). Cogu sahipsiz kaldiysa alacaklisiz kalir (server/ops-gov.js settleGovs)
  for (const [from, { all, heirs }] of hold ? [] : ghosts) {
    if (!isStateKey(from) || s.items.some((it) => it.id === from) || !(sumOf(heirs) > 0.5 * all)) continue;
    const [heir] = [...heirs].sort((a, b) => b[1] - a[1])[0];
    for (const id of Object.keys(s.govs)) {
      const loans = s.govs[id].loans || [];
      if (id === from || !loans.some((l) => l.lender === from)) continue;
      const left = loans.filter((l) => l.lender !== from || id !== heir).map((l) => (l.lender === from ? { ...l, lender: heir } : l));
      const { loans: _l, ...bare } = s.govs[id]; // eslint-disable-line no-unused-vars
      putGov(s, id, left.length ? { ...s.govs[id], loans: left } : bare);
      r.changed.govs.add(id);
    }
  }

  // kendi kodundaki satir: haritadan kalkanda kartinin karsiligi olmayan pay, haritaya donende sahipsiz duran pay
  const share = (id, v) => { if (v.some((x) => x > 0.0005)) land.of(id)[id] = v; else delete land.of(id)[id]; dirty.add(id); };
  for (const [id, had] of leaving) share(id, had.map((v) => Math.max(0, 1 - v)));
  if (returned.length) { const now = landReader(s); for (const id of returned) share(id, now.loose(id)); }
  // koken agirliklari: elinde o kokenden toprak kalmayan satir silinir
  for (const id of dirty) {
    const card = cardOf(s, id);
    if (!card) continue;
    const rows = land.of(id);
    const next = normalizeLand(Object.fromEntries(Object.entries(rows).filter(([o, v]) => (o === id ? v.some((x) => x > 1e-6) : offMap(s, id) || book.of(id).has(o)))
      .map(([o, v]) => [o, v.map((x) => Math.max(1e-9, x))]).sort(([a], [b]) => (a < b ? -1 : 1))));
    if (JSON.stringify(next) === JSON.stringify(card.land || null)) continue;
    const { land: _l, ...bare } = s.govs[id]; // eslint-disable-line no-unused-vars
    putGov(s, id, next ? normalizeGov({ ...bare, land: next }, id) : bare);
    r.changed.govs.add(id);
  }
  // payla hesaplanan ulkenin kaynagi: bugunku topraginin geldigi ulkeler
  for (const id of dirty) {
    const card = cardOf(s, id);
    if (!card || !card.real || card.real.src !== 'pay') continue;
    const row = sourceRow(id, book.of(id));
    if (!row || (!births.has(id) && row.from.join() === (card.real.from || []).join())) continue;
    putGov(s, id, normalizeGov({ ...s.govs[id], real: { ...(births.has(id) ? sizeSource(card.real, row) : card.real), from: row.from } }, id));
    r.changed.govs.add(id);
  }
  // dogan devletin iliskileri ve adini tasiyan taraf kurulumdaki gibi
  const born = [...births].filter((id) => cardOf(s, id));
  if (born.length) {
    try { setupCards(s, r, { rows: [], adopt: born }); } catch (e) { if (!e || typeof e.messageEn !== 'string') throw e; }
    r.data = { ...r.data, born: born.map((id) => ({ id, population: (s.govs[id].econ && s.govs[id].econ.population) || 0 })) };
  }
}

// SPEC-v49: payi yazili eski taslagin (SPEC-v46 oncesi) ustune yeni toprak aktariliyor. Yazili pay yalniz ilk parcanindir; yayinda butun parca icin
// sayilsaydi ikinci ilin nufusu eski sahibinde kalirdi. Pay o an masanin notuna cevrilir: ilk parca yazili payiyla, gerisi haritadan. Kendi basina
// hicbir taslak degismez; masa o ulkenin taslagini yeniden duzenleyince isler
export function renewShares(s, r, before) {
  const fixed = (list) => (Array.isArray(list) ? list : []).filter((x) => !isShareNote(x) && !x.whole && !x.born && !x.after && !isStateKey(x.from) && !isStateKey(x.into));
  const draft = (x, id) => { const ov = x.countries[id] || {}; return (ov.pending && ov.pending.geometry) || ov.geometry || null; };
  for (const [code, ov] of Object.entries([...r.changed.countries].some((c) => s.countries[c] && s.countries[c].pending) ? s.countries : {})) {
    const list = fixed(ov.pending && ov.pending.govShare);
    if (!list.length) continue;
    const kept = new Set(fixed(((before.countries[code] || {}).pending || {}).govShare).map((x) => JSON.stringify(x)));
    let next = ov.pending.govShare;
    for (const key of new Set(list.map((x) => `${x.from}|${x.into}`))) {
      const mine = list.filter((x) => `${x.from}|${x.into}` === key);
      const { from, into, n } = mine[0];
      if (!mine.every((x) => kept.has(JSON.stringify(x))) || [from, into].every((id) => JSON.stringify(draft(before, id)) === JSON.stringify(draft(s, id)))) continue;
      const open = (id) => { const { pending: _p, ...x } = before.countries[id] || {}; const geometry = draft(before, id); return geometry ? { ...x, geometry } : x; }; // eslint-disable-line no-unused-vars
      const [m0, m1] = [before, { ...before, countries: { ...before.countries, [from]: open(from), [into]: open(into) } }].map((x) => publishedMap(x));
      const p = movement(before, m0, m1, changedBoxes(m0, m1, [from, into]), (id) => id).pairs.get(key);
      const k = (o) => originWeight(cardOf(before, from) || { id: from }, o);
      const all = worth(holdings(m0, before.settings).of(from), k);
      const was = p ? worth(p.by, k).map((v, i) => (all[i] > 0 ? Math.min(1, v / all[i]) : 0)) : [0, 0];
      if (!was.some((v) => v > 0)) continue;
      const part = 1 - mine.reduce((x, e) => x * (1 - e.share), 1);
      const moved = new Set(mine.flatMap((x) => x.items || []));
      const keep = p.items.filter((id) => !moved.has(id));
      const note = { n, from, into, was, want: [part, part], ...(keep.length ? { keep } : {}), shock: mine.some((x) => x.shock === true) };
      next = next.flatMap((x) => (x === mine[0] ? [note] : mine.includes(x) ? [] : [x]));
    }
    if (next === ov.pending.govShare) continue;
    s.countries[code] = { ...ov, pending: { ...ov.pending, govShare: normalizeShares(next) } };
    r.changed.countries.add(code);
  }
}

// ---------------------------------------------------------------- onizleme ve yeniden hesap

// Parcanin devri: bugun yayindaki haritada kimin topragi, hangi payla. piece: geometri ya da iller [kod]. Yayinla olacak olan budur:
// yayin bekleyen baska taslaklar da o gun birlikte islenir
function previewShares(s, { piece, provinces, into }) {
  const map = publishedMap(s);
  const codes = Array.isArray(provinces) ? new Set(provinces.filter(isProvinceCode)) : null;
  const geoms = codes ? [...codes].map(provinceGeom).filter(Boolean) : [piece];
  const inPiece = (x, y) => geoms.some((g) => geomHasPoint(g, x, y));
  const book = holdings(map, s.settings);
  const pairs = new Map();
  const at = (id) => { if (!pairs.has(id)) pairs.set(id, { by: new Map(), items: [] }); return pairs.get(id); };
  const origins = codes ? [...new Set([...codes].map((c) => baseOwnerOf(c, { borderBase: 'il' })))].filter(Boolean) : originsIn(boxesOf(piece), map.base);
  for (const o of origins) {
    const p = landPoints(o, map.base);
    if (!p) continue;
    const owner = pointOwners(map, o, p);
    for (let i = 0; i < p.x.length; i++) {
      if (codes ? !codes.has(p.codes[p.prov[i]]) : !inPiece(p.x[i], p.y[i])) continue;
      const id = owner.at(i);
      if (id !== into) put(at(id).by, o, [p.n[i] * p.total[0], p.g[i] * p.total[1]]);
    }
  }
  const owner = ownerIn(map);
  for (const it of facilitiesOf(s)) {
    const ground = it.economy.owner === into ? null : groundOf(owner, it);
    if (ground && inPiece(...ground)) at(it.economy.owner).items.push(it.id);
  }
  const held = into ? worth(book.of(into), (o) => originWeight(cardOf(s, into), o)) : [0, 0];
  return [...pairs].filter(([id]) => id).map(([from, { by, items }]) => {
    const k = (o) => originWeight(cardOf(s, from), o);
    const all = worth(book.of(from), k);
    const gives = worth(by, k);
    const share = BOTH.map((i) => (all[i] > 0 ? Math.min(1, gives[i] / all[i]) : 0));
    const own = by.get(into);
    return { from, share, home: own ? BOTH.map((i) => (gives[i] > 0 ? (share[i] * own[i] * k(into)[i]) / gives[i] : 0)) : null, items,
      small: share.every((v) => v < SMALL) && worth(by, () => [1, 1]).every((v, i) => v < SMALL * held[i]) };
  }).sort((a, b) => b.share[0] - a.share[0]);
}
const boxesOf = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => p[0].reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [Infinity, Infinity, -Infinity, -Infinity]));
const okPiece = (g) => isObj(g) && ['Polygon', 'MultiPolygon'].includes(g.type) && Array.isArray(g.coordinates) && g.coordinates.length > 0
  && (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).every((p) => Array.isArray(p) && p.length && p.every((ring) => Array.isArray(ring) && ring.length > 3 && ring.every((c) => Array.isArray(c) && num(c[0]) && num(c[1]))));

// Ulkenin haritadaki topraginin resmi degerleri: { population, gdp (kartin parasiyla; kuru ya da verisi yoksa null) } ya da null
export function landValue(s, id) {
  const card = cardOf(s, id);
  const by = [...holdings(publishedMap(s), s.settings).of(id)];
  // resmi degeri olmayan kokenden kucuk bir parca varsa onun kaba olcegi yeter (land-points.js)
  const total = (list, i) => list.reduce((n, [, w]) => n + w[i], 0);
  // resmi degeri olmayan kokenden gelen parca sayilmaz; topragin cogu oyleyse beklenen deger de yok
  const known = (code) => by.filter(([o]) => { const row = realData(o); return row && row.get(code); });
  const sum = (code, i) => { const list = known(code); return total(list, 0) > 0.9 * total(by, 0) ? total(list, i) : 0; };
  const people = card ? sum('SP.POP.TOTL', 0) : 0;
  if (!(people > 0)) return null;
  const code = cardCurrencyCode(card, fxOf(s));
  const rate = code ? perUsd(fxOf(s), code) : null;
  return { population: Math.round(people), gdp: (rate && sum('NY.GDP.MKTP.CD', 1) * rate) || null };
}

// GET /sessions/:sid/gov-land -> { land }: topragi butun ulkesinden farkli ulkeler ve devletler (server/land-held.js landParts); kurulum ve "Gerçek
// veri" onizlemesi okur. GET .../gov-land/:owner -> { expected }: ulke penceresi acilinca sorulur (gidis gibi: islem degildir). Yalniz Kriz
// Masasi; oteki girisin, olmayan ulkenin ve bilinmeyen kodun yaniti aynidir (404). GET .../gov-held -> { held }: isgal altindaki iller
export function registerLandRoutes(router, { tokenOf, HttpError }) {
  router.get('/sessions/:sid/gov-held', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.sid || !isAdmin(found.profile)) throw new HttpError(404, 'Ülke durumu bulunamadı', 'Country status not found');
    res.json({ held: heldList(found.session) });
  });
  router.get('/sessions/:sid/gov-land', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    if (found.session.id !== req.params.sid || !isAdmin(found.profile)) throw new HttpError(404, 'Ülke durumu bulunamadı', 'Country status not found');
    res.json({ land: landParts(found.session) });
  });
  router.get('/sessions/:sid/gov-land/:owner', (req, res) => {
    res.set('Cache-Control', 'no-store');
    const found = tokenOf(req);
    if (!found) throw new HttpError(401, 'Giriş gerekli', 'Sign-in required');
    const { session, profile } = found;
    const { sid, owner } = req.params;
    if (session.id !== sid || !isAdmin(profile) || !isGovKey(owner) || !cardOf(session, owner)) throw new HttpError(404, 'Ülke durumu bulunamadı', 'Country status not found');
    res.json({ expected: landValue(session, owner) });
  });
}

export function registerLandOps(H) {
  // Okur: { piece | provinces, into } -> { shares: [{ from, share, home, items, small }] }
  H['gov:land'] = { admin: true, fn(s, P, op, r) {
    r.readOnly = true;
    if (op.into && !(typeof op.into === 'string' && isGovKey(op.into))) fail('Alan ülke geçersiz', 'The receiving country is invalid');
    if (!Array.isArray(op.provinces) && !okPiece(op.piece)) fail('Verilen toprak okunamadı', 'The territory could not be read');
    r.data = { shares: previewShares(s, { piece: op.piece, provinces: op.provinces, into: op.into || '' }) };
  } };
  // { id }: kartin buyuklukleri haritadaki topraginin resmi degerlerine gelir; oranlar, dereceler ve borc kalemleri kalir
  H['gov:remap'] = { admin: true, fn(s, P, op, r) {
    const name = govTarget(s, op.id);
    const old = cardOf(s, op.id);
    const want = old && !offMap(s, op.id) ? landValue(s, op.id) : null;
    if (!want || !(isObj(old.econ) && num(old.econ.population))) fail(`${name.tr}: haritadaki toprağının resmi nüfusu bilinmiyor`, `${name.en}: the official population of its territory on the map is not known`);
    const fx = fxOf(s);
    const ctx = { fx, gameDate: s.settings.gameDate, state: s, world: worldInputs(s).of(op.id) };
    const { land: was, ...fitted } = fitCard(old, want, ctx);
    const free = isStateKey(op.id) ? null : landReader(s).loose(op.id); // degeri artik kartta olmayan sahipsiz payi: sahiplenilince geri gelir
    const next = isStateKey(op.id) ? was && Object.fromEntries(Object.keys(was).map((o) => [o, [1, 1]])) : free.some((v) => v > 0) ? { [op.id]: free.map((v) => Math.max(1e-9, v)) } : null;
    const card = stampGov(old, normalizeGov({ ...fitted, ...(next ? { land: next } : {}) }, op.id), Date.now());
    checkCaps(s, old, card);
    putGov(s, op.id, card);
    r.changed.govs.add(op.id);
    r.target = op.id;
    const n = govName(s, op.id);
    setTitle(r, n.tr, n.en);
    r.data = { gov: card };
  } };
}
