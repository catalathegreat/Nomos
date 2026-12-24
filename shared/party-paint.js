// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulkelerin oynayan tarafin renginde boyanmasi (v49 P-11). Saf modul: kurulum
// islemi (server/ops-gov-setup.js, paint) ve kurulmus komitenin dugmesi (public/js/gov-setup-many.js) ayni adimlari kullanir. Renk sorulmaz, yalniz
// taraf; ulkeye yeni alan yazilmaz, panelin Taraf cipiyle ayni stil. Masanin elle boyadigi (notr olmayan, etiketli ya da taslakta renkli) ulkeye
// dokunulmaz. Yeni degisiklik herkese aciktir; var olanin gorunurlugu ve katmani kalir. Toprak aktarilinca sinir oynar, renk yeni sahibinin olur.
import { partiesOf, playersOf } from './gov-players.js';
import { NEUTRAL_PARTY_COLOR, bareLand, flatStyle, partyStyle, recolorCounts, recolorStepBytes, takesPartyStyle } from './party.js';
import { isProvinceCode } from './admin1.js';
import { normalizeHex } from './schema.js';
import { isStateKey, offMap } from './gov.js';
import { UNDO_STEP_BYTES } from './move.js';

const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// public/js/countries-core.js NEUTRAL_OVERRIDE_STYLE ile ayni: gorunumu degistirmeyen yeni degisiklik
export const PLAIN_STYLE = Object.freeze({ paletteId: '', color: '#94a3b8', color2: '', pattern: 'solid', fg: '', border: '#94a3b8', fillOpacity: 0, opacity: 0.9, weight: 0.8, dashArray: '' });
const FILL = 0.35; // panelden ilk kez renk verilen ulkenin dolgusu
const GREYS = new Set(['', PLAIN_STYLE.color, '#64748b']);

const unpainted = (s) => !isObj(s) || (!s.paletteId && (s.pattern || 'solid') === 'solid' && !s.color2 && GREYS.has(normalizeHex(s.color)));
const painted = (s, color) => ({ ...PLAIN_STYLE, ...(isObj(s) ? s : {}), ...partyStyle(color), fillOpacity: Math.max(FILL, Number(s && s.fillOpacity) || 0) });

// state: masanin tam durumu; ids: bu ulkeler (verilmezse karti olan butun ulkeler). Doner: uygulanacak adimlar (country:batch bicimi)
export function paintSteps(state, ids = null) {
  const parties = partiesOf(state).filter((p) => !p.observer && normalizeHex(p.color));
  const out = [];
  for (const id of ids || Object.keys(isObj(state.govs) ? state.govs : {})) {
    if (offMap(state, id)) continue;
    const [player] = playersOf(state, id, parties); // ulkeyi iki taraf oynuyorsa Taraflar sirasinda once gelen
    if (!player) continue;
    if (isStateKey(id)) {
      const it = (state.items || []).find((x) => x.id === id);
      if (it && unpainted(it.style)) out.push({ kind: 'item:update', id, patch: { style: { ...(it.style || {}), ...partyStyle(player.color), fillOpacity: Math.max(FILL, Number(it.style && it.style.fillOpacity) || 0) } } });
      continue;
    }
    const ov = isObj(state.countries) && isObj(state.countries[id]) ? state.countries[id] : null;
    if (ov && (!unpainted(ov.style) || (isObj(ov.pending) && !unpainted(ov.pending.style)))) continue;
    out.push({ kind: 'country:update', code: id, patch: { style: painted(ov && ov.style, player.color), ...(ov ? {} : { visibility: { mode: 'public', allowedProfiles: [], allowedGroups: [] } }) } });
  }
  return out;
}

// v50 (v49 F-6'nin devami): taraf renk degistirince Taraf cipi onu gosteren her sey yeni renge gecer: ok, cizgi, alan, daire, il, ulke,
// haritada dogan devlet ve ulkenin taslagindaki renk. Kural cipinkidir (party.js styleParty, landParty): tek renkli, etiketsiz ve eski renkte;
// esit renkli iki tarafta once gelen. Yalniz oynayani o rengi tasiyan ulkede oynayan gecerli (ordusuz taraf da). Notr gri cizim ve boyanmamis ulke
// tarafin rengi gri olsa da boyanmaz. Yalniz renk yazilir: gorunurluk, katman ve damga kalir (renk tek basina "Haritadaki yenilikler" sayilmaz).
// changes: [{ id, from, to }] (birden cok taraf ayni anda okunur: renkleri degis tokus olan iki taraf karismaz). Tarafin kaydi yazilmadan once ya da
// sonra cagrilabilir. Doner: [{ coll: 'countries' | 'items', id, before, after }]
export function partyRecolor(state, changes) {
  const moved = new Map();
  for (const { id, from, to } of changes) {
    const [was, next] = [normalizeHex(from), normalizeHex(to)];
    if (was && next && was !== next) moved.set(id, { was, next });
  }
  if (!moved.size) return [];
  const hot = new Set([...moved.values()].map((x) => x.was));
  const parties = partiesOf(state).map((p) => ({ ...p, hex: moved.has(p.id) ? moved.get(p.id).was : normalizeHex(p.color) }));
  const chip = new Map(); // renk -> cipin gosterdigi ordu
  for (const p of parties) if (p.faction && p.hex && !chip.has(p.hex)) chip.set(p.hex, p.id);
  const govs = isObj(state.govs) ? state.govs : {};
  // Stilin yeni hali ya da null (izlemiyor). owner: ulkenin ya da devletin kimligi, cizimde ve ilde ''
  const dye = (s, owner, item) => {
    if (!flatStyle(s)) return null;
    const was = normalizeHex(s.color);
    if (!hot.has(was) || ((owner || !item) && bareLand(s))) return null;
    const own = owner && Object.hasOwn(govs, owner) ? playersOf(state, owner, parties).filter((p) => p.hex === was) : [];
    const id = own.length ? (own.find((p) => moved.has(p.id)) || own[0]).id : item && was === NEUTRAL_PARTY_COLOR ? '' : chip.get(was);
    if (!moved.has(id)) return null;
    const { next } = moved.get(id);
    return { ...s, color: next, ...(normalizeHex(s.border) === was ? { border: next } : {}) };
  };
  const out = [];
  for (const [id, before] of Object.entries(isObj(state.countries) ? state.countries : {})) {
    if (!isObj(before)) continue;
    const owner = isProvinceCode(id) ? '' : id;
    const style = dye(before.style, owner, false);
    const draft = isObj(before.pending) ? dye(before.pending.style, owner, false) : null;
    if (style || draft) out.push({ coll: 'countries', id, before, after: { ...before, ...(style ? { style } : {}), ...(draft ? { pending: { ...before.pending, style: draft } } : {}) } });
  }
  for (const before of Array.isArray(state.items) ? state.items : []) {
    if (!takesPartyStyle(before)) continue;
    const style = dye(before.style, before.type === 'polygon' && before.kind === 'state' ? before.id : '', true);
    if (style) out.push({ coll: 'items', id: before.id, before, after: { ...before, style } });
  }
  return out;
}

// Boyananlarin sayisi: { countries (haritada dogan devlet dahil), provinces, shapes (ok, cizgi, alan, daire) }. Haritadan kaldirilmis ulke de
// izler (geri gelince yeni renkte olsun) ama sayilmaz
export function wornCounts(worn) {
  const out = { countries: 0, provinces: 0, shapes: 0 };
  for (const { coll, id, before } of worn) {
    if (coll === 'items') out[before.kind === 'state' ? 'countries' : 'shapes']++;
    else if (before.hidden !== true) out[isProvinceCode(id) ? 'provinces' : 'countries']++;
  }
  return out;
}

// Taraf panelinin sayilari: shared/party.js recolorCounts ve wornCounts; tooBig boyanan her seyi sayar. partyId: ordu ya da ordusuz giris
export function recolorPlan(state, partyId, { size = true } = {}) {
  const f = (state.factions || []).find((x) => x.id === partyId);
  const from = (f || (state.profiles || []).find((x) => x.id === partyId) || {}).color;
  const worn = partyRecolor(state, [{ id: partyId, from, to: normalizeHex(from) === '#000000' ? '#ffffff' : '#000000' }]);
  const out = { ...recolorCounts(state, partyId, { size: false }), ...wornCounts(worn) };
  if (size) out.tooBig = !!f && recolorStepBytes(state, partyId, worn) > UNDO_STEP_BYTES;
  return out;
}
