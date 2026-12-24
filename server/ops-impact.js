// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Savasin ulkelere etkisi (docs/SPEC-v41.md 2): battle:apply'in ulke
// adimi ve raporun onizlemesi (battle:impact). Catisma, cephe savasi ve uzaktan vurus ayni yoldan gecer. Onizleme ayri bir hesap
// degildir: ayni battle:apply oturumun sig kopyasinda calisir, ekrana onun yazdigi satirlar gider. Yalniz Kriz Masasi; rapor ve bu
// satirlar delegeye hic gitmez.
import { econView } from '../shared/econ-link.js';
import { normalizeGov, offMap } from '../shared/gov.js';
import { normalizeGameDate } from '../shared/schema.js';
import { placeNear } from '../shared/civil.js';
import { worldInputs, impactOf } from '../shared/world-inputs.js';
import { warLosses, applyWarLosses, impactRow } from '../shared/war-impact.js';
import { countryAt } from './country-at.js';
import { putGov, stampGov } from './ops-gov.js';
import { fail, isObj, hasOwn } from './ops-helpers.js';

// Sivil kaybin yeri simulasyonda yazilir: en yakin yerlesimin kendisi (ikon sinirin oteki yaninda olabilir). Yerlesim yoksa alan yok
export function placeAt(item, places) {
  const c = item && item.geometry && item.geometry.type === 'Point' ? item.geometry.coordinates : null;
  const near = c ? placeNear({ lat: c[1], lng: c[0] }, places) : null;
  return near && near.place ? { at: [near.place.lng, near.place.lat] } : {};
}

// battle:apply once cagirir (yazmaz: kayiplar ve "once" gorunumu burada olculur). Doner: null (kapali) ya da commit(r) -> { rows, stray, bare }.
// commit kartlari yazar; once ve sonra ayni econView ile karsilastirilir (ordunun kucuku ve vurulan tesis de farka girer)
export function planWarImpact(s, report) {
  const impact = impactOf(s);
  if (!(impact > 0)) return null;
  const date = normalizeGameDate(s.settings && s.settings.gameDate) || '';
  const fx = s.settings && isObj(s.settings.fx) ? s.settings.fx : null;
  const world = worldInputs(s);
  const at = new Map((Array.isArray(report.basis) ? report.basis : []).map((b) => [b.itemId, [b.lng, b.lat]]));
  const ownerAt = (c) => {
    const it = at.has(c.itemId) ? null : s.items.find((x) => x.id === c.itemId && x.type === 'marker');
    return (Array.isArray(c.at) && countryAt(s, c.at)) || countryAt(s, at.get(c.itemId) || (it && it.geometry.coordinates));
  };
  const { by, stray } = warLosses(report, s, { index: world.index, ownerAt });
  const view = (id, W) => econView({ ...s.govs[id], id }, { fx, gameDate: date, world: W.of(id) });
  const hit = [];
  const bare = []; // durumu ya da nufusu girilmemis ulkeler: kayip islenemez
  for (const [id, entry] of by) {
    const old = isObj(s.govs) && hasOwn(s.govs, id) && !offMap(s, id) ? s.govs[id] : null;
    if (!old || !(isObj(old.econ) && old.econ.population > 0)) bare.push(id);
    if (!old) continue;
    const changed = applyWarLosses(old, entry, { date, impact });
    const next = changed === old ? null : normalizeGov(changed, id);
    if (next) hit.push({ id, entry, old, next, before: view(id, world) });
  }
  return (r) => {
    const now = Date.now();
    for (const x of hit) {
      putGov(s, x.id, stampGov(x.old, x.next, now));
      r.changed.govs.add(x.id);
    }
    const after = hit.length ? worldInputs(s) : null;
    const rows = hit.map((x) => impactRow(x.id, x.entry, x.before, view(x.id, after))).filter((x) => Object.keys(x).some((k) => Array.isArray(x[k])));
    return { rows, stray, bare };
  };
}

export function registerImpactOps(H) {
  // { id, retreat?: true }: "Ülkelere etkisi" onizlemesi. Durumu degistirmez. Doner: { rows, stray: [ulkesi olmayan taraf], bare: [nufusu girilmemis
  // ulke], off: "Savaşın ülkelere etkisi" kapali }
  H['battle:impact'] = { admin: true, fn(s, P, op, r, ctx) {
    r.readOnly = true;
    if (typeof op.id !== 'string') fail('Çatışma raporu bulunamadı', 'Battle report not found');
    const copy = { ...s, items: s.items.slice(), factions: s.factions.slice(), battles: s.battles.slice(), ...(isObj(s.govs) ? { govs: { ...s.govs } } : {}) };
    const dry = { changed: { items: new Set(), factions: new Set(), battles: new Set(), govs: new Set() }, data: {}, title: '', titleEn: '' };
    H['battle:apply'].fn(copy, P, { id: op.id, retreat: op.retreat === true }, dry, ctx); // cekilen birlik isgali birakir (SPEC-v44 1.2)
    r.data = { rows: dry.data.battle.impact || [], stray: dry.data.stray || [], bare: dry.data.bare || [], off: !(impactOf(s) > 0) };
  } };
}
