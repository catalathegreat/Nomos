// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Ulke kurulumu ve ulkeyi kim oynuyor (docs/SPEC-v42.md 2):
//   gov:setup   secilen ulkelerin kartlari tek islemde dogar (tek ulkenin kurulum ekrani da buradan gecer)
//   gov:player  kurulmus ulkeyi oynayan taraf
//   followPlayers  taraflarin girisleri degisince (hangi islemle olursa olsun) ulkelerin delegasyonu; applyOp cagirir
// Hepsi yalniz Kriz Masasi; her islem tek geri al adimi. Kural: once dogrulama, sonra yazim. Butun rakamlar oyun verisidir.
import { normalizeGameDate } from '../shared/schema.js';
import { normalizeGov, normalizeModel, normalizeLand, govBytes, govsBytes, isGovKey, isStateKey, offMap, GOV_BYTES_MAX, GOVS_MAX, GOVS_TOTAL_BYTES } from '../shared/gov.js';
import { NEUTRAL_SCORE } from '../shared/neutral-relations.js';
import { setupCard, startProfile, setupSize } from '../shared/gov-setup.js';
import { partiesOf, partyNamed, playerChange, followMembers } from '../shared/gov-players.js';
import { modelAnchors, syncAnchors } from '../shared/econ-link.js';
import { worldInputs } from '../shared/world-inputs.js';
import { FILL_ONE } from '../shared/gov-real.js';
import { looseLand } from '../shared/land-weights.js';
import { perUsd, suggestedCurrency, cardCurrencyCode, markAutoRows } from '../shared/fx.js';
import { foldName, partyCountryIndex } from '../shared/party-country.js';
import { effectiveVisibility } from '../shared/visibility.js';
import { fail, isObj, hasOwn, setTitle, checkPartyCount, sameContent, oneCountryStamp } from './ops-helpers.js';
import { fxOf, writeFx, addCustomCurrency } from './ops-fx.js';
import { newRealCard, realModel, updateRealCard } from './gov-real.js';
import { landReader } from './land-held.js';
import { landPoints } from './land-points.js';
import { paintSteps } from '../shared/party-paint.js';
import { putGov, govName, stampGov, govTarget, checkLimits, cleanDelegation, seedMissing } from './ops-gov.js';

export const SETUP_MAX = 250; // bir islemde kurulan ulke
const REAL_KIND = 'real'; // SPEC-v43: Dunya Bankasi verisiyle (server/gov-real.js)

const cardsOf = (s) => (isObj(s.govs) ? s.govs : {});
const rowsOf = (card) => (Array.isArray(card.relations) ? card.relations : []);
const closed = (s, id) => {
  const card = s.govs[id];
  if (Array.isArray(card.secret) && card.secret.includes('relations')) return true;
  if (!isStateKey(id)) return false;
  const it = s.items.find((x) => x.id === id);
  return effectiveVisibility(it, s.layers.find((l) => l.id === it.layerId)).mode !== 'public';
};

// Taraf (ordu) ya da ordusuz giris; '' kimse
function checkParty(s, id) {
  if (id === undefined || id === null || id === '') return '';
  const hit = typeof id === 'string' ? partiesOf(s).find((x) => x.id === id) : null;
  if (!hit) fail('Taraf bulunamadı', 'Party not found');
  checkPartyCount(hit.members.length);
  return id;
}

// Ulkelerin haritadaki topragi (islem basina bir kez): herkese acik haritadan; masanin yayinlamadan kurdugu devlet kendi topragiyla
function landOf(s) {
  const open = landReader(s);
  const own = new Map();
  return Object.assign((id) => {
    if (!isStateKey(id) || open.map.shape(id)) return open;
    if (!own.has(id)) own.set(id, landReader(s, id));
    return own.get(id);
  }, { open });
}
// Ulkenin kendi parasi; yeni devlette topraginin geldigi ulkeninki (o ulkenin kartindaki para, yoksa resmi parasi)
function homeCurrency(s, id, home, fx) {
  const there = home && home !== id && hasOwn(cardsOf(s), home) ? cardCurrencyCode({ ...s.govs[home], id: home }, fx) : null;
  return there || (home && suggestedCurrency(home, fx) || { code: '' }).code;
}
const pair = (v) => (v.some((x) => x > 0) ? v.map((x) => Math.max(1e-9, x)) : null);
const withLand = (card, land, id) => { const { land: _l, ...rest } = card; const next = land && normalizeLand(land); return normalizeGov(next ? { ...rest, land: next } : rest, id); }; // eslint-disable-line no-unused-vars
// Kurulan ya da resmi degerine donen kartin toprak kaydi (server/land.js): ulkede, degeri kartta olmayan sahipsiz payi; devlette kokenleri.
// Kokenin kartinda o toprak hala sayiliyorsa devlet kokensiz kalir (silinince degeri o karta ikinci kez eklenmesin)
function setupLand(draft, id, land) {
  const state = isStateKey(id);
  const by = land.open.map.shape(id) && (state || land.open.changed().has(id)) ? land.open.book.of(id) : new Map();
  const taken = [];
  for (const [o, w] of by) {
    if (o === id) continue;
    const card = hasOwn(draft.govs, o) && !offMap(draft, o) ? { ...draft.govs[o], id: o } : null;
    if (!card) continue;
    const free = looseLand(card);
    const part = w.map((v, i) => v / landPoints(o).total[i]);
    if (state && part.some((v, i) => v > free[i] * 1.02 + 0.0005)) return null;
    const left = pair(free.map((v, i) => (v - part[i] > 0.0005 ? v - part[i] : 0)));
    taken.push([o, { ...(card.land || {}), [o]: left }]);
  }
  for (const [o, rows] of taken) { if (!rows[o]) delete rows[o]; draft.govs[o] = withLand(draft.govs[o], rows, o); }
  if (!state) { const free = offMap(draft, id) ? null : pair(land.open.loose(id, draft.govs)); return free && { [id]: free }; }
  return by.size ? Object.fromEntries([...by.keys()].sort().map((o) => [o, [1, 1]])) : null;
}

// Istek satirlari: gecersiz bir satir butun islemi reddeder
function readList(s, list, land) {
  if (!Array.isArray(list) || !list.length || list.length > SETUP_MAX) {
    fail(`Kurulacak ülke listesi geçersiz (en çok ${SETUP_MAX} ülke)`, `The list of countries to set up is invalid (at most ${SETUP_MAX} countries)`);
  }
  const seen = new Set();
  return list.map((x) => {
    if (!isObj(x)) fail('Ülke listesi geçersiz', 'The country list is invalid');
    govTarget(s, x.id);
    if (seen.has(x.id)) fail('Aynı ülke listede iki kez geçiyor', 'The same country appears twice in the list');
    seen.add(x.id);
    const kind = x.kind === undefined ? 'middle' : x.kind;
    const size = x.size === undefined ? 'm' : x.size;
    const real = kind === REAL_KIND;
    const row = real ? land(x.id).row(x.id) : null; // SPEC-v46 3.2, 3.3: elindeki topraga gore
    if (real && !row) {
      const n = govName(s, x.id);
      fail(`${n.tr}: bu ülke için resmi veri yok`, `${n.en}: there is no official data for this country`);
    }
    if (!real && !startProfile(kind)) fail('Ülke tipi geçersiz', 'Invalid country type');
    if (!setupSize(size)) fail('Ülke büyüklüğü geçersiz', 'Invalid country size');
    if (x.currency !== undefined && x.currency !== null && typeof x.currency !== 'string') fail('Para birimi geçersiz', 'Invalid currency');
    if (x.tune !== undefined && x.tune !== null && !isObj(x.tune)) fail('İnce ayar geçersiz', 'Invalid fine tuning');
    const some = real && Array.isArray(x.fill); // yeni ulkede de (SPEC-v46 K4: FILL_CASH)
    if (some && (x.refresh || !x.fill.length || !x.fill.every((k) => FILL_ONE.includes(k)))) fail('Doldurulacak alanlar geçersiz', 'The fields to fill are invalid');
    // gercek veride sayi istemciden alinmaz: ince ayar ve buyukluk okunmaz
    return { id: x.id, currency: x.currency, customCurrency: x.customCurrency, tune: x.tune, kind, size, row, home: isStateKey(x.id) ? land(x.id).home(x.id) : x.id, party: checkParty(s, x.party), fill: some ? [...new Set(x.fill)] : real && x.fill === true, refresh: real && x.refresh === true };
  });
}

// SPEC-v42 2.6, SPEC-v46 O1: kartta satiri olmayan ulkeyle iliski notrdur (5 puan) ve satir yazilmaz; 215 ulkede 46.000 notr satir dosyayi ve
// ay yamasini sisiriyordu. Karsi kart bu ulkeye baska bir puan vermisse yeni kart onun puanini alir (bolum ya da devlet gizliyse almaz:
// puan acik karttan okunmasin). govs: taslak (yeni kartlar dahil), yerinde guncellenir; duran kart degismez
function relate(draft, fresh) {
  const alive = new Set(draft.items.map((it) => it.id));
  const here = (id) => (isStateKey(id) ? alive.has(id) : !offMap(draft, id)); // silinen devletin karti adimin sonunda kalkar
  const born = new Map(fresh.filter(here).map((id) => { const n = govName(draft, id); return [id, [foldName(n.tr), foldName(n.en)]]; }));
  const lists = new Map();
  for (const [id, there] of Object.entries(draft.govs)) {
    if (fresh.includes(id) || !here(id) || closed(draft, id)) continue;
    for (const [b, names] of born) {
      const own = rowsOf(there).find((x) => x.code === b) || rowsOf(there).find((x) => !x.code && names.includes(foldName(x.name)));
      if (own && own.score !== NEUTRAL_SCORE) lists.set(b, [...(lists.get(b) || []), { name: '', code: id, score: own.score }]);
    }
  }
  for (const [id, relations] of lists) draft.govs[id] = normalizeGov({ ...draft.govs[id], relations }, id); // fazlasi GOV_LIMITS.relations'ta kirpilir
}

// Orduya yazilan ulke (playerChange factions)
const withFactions = (all, changed) => (changed.length ? all.map((f) => changed.find((x) => x.id === f.id) || f) : all);

// Dogan devletin adini tasiyan tek taraf (kurulum penceresinin hazir secimi gibi); baska ulkeyi oynuyorsa ''
function namedParty(draft, id) {
  const n = govName(draft, id);
  const hit = partyNamed(partiesOf(draft), [n.tr, n.en]);
  if (!hit) return '';
  const owner = hit.faction ? partyCountryIndex(draft).of(hit.id).owner || hit.faction.country : Object.entries(draft.govs).some(([k, c]) => k !== id && c.delegation && (c.delegation.profiles || []).includes(hit.id));
  return owner && owner !== id ? '' : hit.id;
}

// Kartlarin kurulmasi: once hesap ve dogrulama, sonra yazim (hata firlatirsa oturum degismemistir).
//   rows: yeni kartlar [{ id, kind, size, row (resmi satir), home (parasinin ulkesi), currency?, customCurrency?, tune?, party, fill }]
//   redo: kurulmus ulkeler [{ ...row, refresh, fill }], adopt: bu islemde toprakla dogmus devletler (server/land.js): iliskileri ve oynayan tarafi
//   land: ulkelerin topragi (landOf); dogan devlette yok, toprak kaydini server/land.js yazar
export function setupCards(s, r, { rows, redo = [], adopt = [], land = null }) {
  if (Object.keys(cardsOf(s)).length + rows.length > GOVS_MAX) fail(`Bu komitede en fazla ${GOVS_MAX} ülke durumu olabilir`, `This committee can have at most ${GOVS_MAX} country statuses`);
  const today = normalizeGameDate(s.settings && s.settings.gameDate);
  const fx0 = fxOf(s);
  let fx = fx0;
  const draft = { ...s, govs: { ...cardsOf(s) } };
  const changedFactions = new Map();
  const opening = new Map(); // gercek veriyle dogan ulke -> kendi capalari (borc faizi, petrol geliri)
  const usd = [];
  const played = (id, party) => {
    if (!party) return;
    const play = playerChange(draft, id, party);
    if (play.delegation) draft.govs[id] = cleanDelegation(s, normalizeGov({ ...draft.govs[id], delegation: play.delegation }, id));
    draft.factions = withFactions(draft.factions, play.factions);
    for (const f of play.factions) changedFactions.set(f.id, f);
  };
  for (const x of rows) {
    let currency = typeof x.currency === 'string' ? x.currency : '';
    if (x.currency === undefined || x.currency === null) currency = homeCurrency(s, x.id, x.home, fx);
    if (x.customCurrency !== undefined && x.customCurrency !== null) {
      const added = addCustomCurrency(fx, x.customCurrency, today);
      if (currency !== added.code) fail('Oluşturulan kurgusal para aynı işlemde ülkenin parası olarak seçilmeli', 'The fictional currency must be chosen as the country currency in the same step');
      fx = markAutoRows(added.fx, [added.code]);
    }
    fx = seedMissing(fx, [currency]);
    if (x.kind === REAL_KIND) {
      const born = newRealCard(x.row, { currency, fx, fill: x.fill, today });
      draft.govs[x.id] = normalizeGov({ ...born.card, ...(today ? { settledThrough: today } : {}) }, x.id);
      opening.set(x.id, born.own);
      if (born.usd) usd.push(x.id);
    } else {
      const { model: _m, ...patch } = setupCard({ kind: x.kind, size: x.size, currency, perUsd: currency ? perUsd(fx, currency) : null, tune: x.tune }); // eslint-disable-line no-unused-vars
      draft.govs[x.id] = normalizeGov({ ...patch, ...(today ? { settledThrough: today } : {}) }, x.id);
    }
    checkLimits(s, x.id, null, draft.govs[x.id], fx);
    played(x.id, x.party);
  }
  if (land) for (const x of [...rows].sort((a, b) => isStateKey(a.id) - isStateKey(b.id))) { const next = setupLand(draft, x.id, land); if (next) draft.govs[x.id] = withLand(draft.govs[x.id], next, x.id); }
  if (redo.length) fx = seedMissing(fx, redo.map((x) => cardCurrencyCode(s.govs[x.id], fx) || (suggestedCurrency(x.home, fx) || {}).code));
  if (fx !== fx0) draft.settings = { ...s.settings, fx };
  for (const id of adopt) played(id, namedParty(draft, id));
  const fresh = rows.map((x) => x.id);
  relate(draft, [...fresh, ...adopt]);
  // capalar butun kartlar yerindeyken: ordu (ada gore baglanan taraf da), iliskiler ve alacaklar denge sayilir
  const world = worldInputs(draft, { watch: [...fresh, ...redo.map((x) => x.id)] });
  const now = Date.now();
  const out = new Map();
  const noRate = [];
  const updated = [];
  const again = new Map(redo.map((x) => [x.id, x]));
  for (const [id, card] of Object.entries(draft.govs)) {
    const old = hasOwn(cardsOf(s), id) ? s.govs[id] : null;
    const x = again.get(id);
    if (card === old && !x) continue;
    const ctx = { fx, gameDate: today, state: draft, world: world.of(id) };
    let next = old ? (old.model && card !== old ? normalizeGov(syncAnchors({ ...old, id }, { ...card, id }, ctx), id) : card)
      : normalizeGov({ ...card, model: opening.has(id) ? realModel({ ...card, id }, ctx, opening.get(id)) : normalizeModel(modelAnchors({ ...card, id }, ctx)) }, id);
    if (x) {
      const done = updateRealCard(x.row, { ...next, id }, { refresh: x.refresh, fill: x.fill, ctx, today });
      if (done) {
        next = normalizeGov(done, id);
        // resmi degerler elindeki topragindir: koken katlari 1'e doner, sahipsiz pay haritadan
        if (x.refresh && land) next = withLand(next, isStateKey(id) ? next.land && Object.fromEntries(Object.keys(next.land).map((o) => [o, [1, 1]])) : setupLand(draft, id, land), id);
        checkLimits({ ...s, govs: draft.govs }, id, old, next, fx);
      } else noRate.push(id);
      if (sameContent(old, next)) continue;
      if (done) updated.push(id);
      out.set(id, stampGov(old, next, now));
      if (govBytes(out.get(id)) > GOV_BYTES_MAX) fail(`Bir ülke durumu en fazla ${GOV_BYTES_MAX / 1024} KB olabilir`, `A country status can be at most ${GOV_BYTES_MAX / 1024} KB`);
      continue;
    }
    // oteki kartin damgasi kalir: delegasyon, gormedigi bir devletin kuruldugunu damgadan okumasin
    out.set(id, stampGov(old, next, old ? old.updatedAt : now));
    if (!old && govBytes(out.get(id)) > GOV_BYTES_MAX) fail(`Bir ülke durumu en fazla ${GOV_BYTES_MAX / 1024} KB olabilir`, `A country status can be at most ${GOV_BYTES_MAX / 1024} KB`);
  }
  if (govsBytes({ ...draft.govs, ...Object.fromEntries(out) }) > GOVS_TOTAL_BYTES) {
    fail(`Bu komitenin ülke durumları toplam en fazla ${GOVS_TOTAL_BYTES / 1024 / 1024} MB olabilir: daha az ülke seçin`,
      `The country statuses of this committee can be at most ${GOVS_TOTAL_BYTES / 1024 / 1024} MB in total: choose fewer countries`);
  }
  if (!fresh.length && redo.length && noRate.length === redo.length) {
    fail('Bu ülkenin para biriminin kuru yok: önce kuru belirleyin', 'There is no exchange rate for the currency of this country: set the rate first');
  }
  // ---- yazim: buradan sonra ret yok
  for (const [id, card] of out) { putGov(s, id, card); r.changed.govs.add(id); }
  if (changedFactions.size) {
    s.factions = withFactions(s.factions, [...changedFactions.values()]);
    for (const id of changedFactions.keys()) r.changed.factions.add(id);
  }
  if (fx !== fx0) { writeFx(s, fx); r.changed.session = true; }
  return { fresh, updated, usd, noRate, wrote: out.size > 0 || fx !== fx0, ...(fx !== fx0 ? { fx } : {}) };
}

export function registerGovSetupOps(H) {
  // { list: [{ id, kind, size, currency?, party?, tune?, customCurrency? }] }. currency yoksa ulkenin kendi parasi (yeni devlette geldigi ulkeninki), ''
  // para birimsiz; eksik kur tohumlanir. tune: ince ayar (shared/gov-setup.js setupPatch). party: oynayan taraf (ordu ya da ordusuz giris kimligi),
  // yoksa kimse. Karti olan ulke atlanir ve doner (skipped); hepsinin karti varsa hata. Toplam tavani asan islem butunuyle reddedilir.
  // SPEC-v43: kind 'real' resmi veriyle kurar (SPEC-v46 3: elindeki topraga gore, devlette de); fill bos alanlari oyun degeriyle doldurur. Karti
  // olan ulkede refresh resmi alanlari yeniler ve yeni denge yazar, fill yalniz bos alanlari doldurur (dizi, yeni ulkede de: yalniz o mansetleri,
  // shared/gov-real.js FILL_ONE). Kuru olmayan para yerine USD (r.data.usd); kurulmus ulkenin parasinin kuru yoksa o ulke atlanir (r.data.noRate).
  // Degisen kurulmus ulkeler r.data.updated. paint: true ise yeni ulkeler oynayan tarafin renginde boyanir (r.data.painted).
  H['gov:setup'] = { admin: true, fn(s, P, op, r) {
    const land = landOf(s);
    const list = readList(s, op.list, land);
    const rows = list.filter((x) => !hasOwn(cardsOf(s), x.id));
    const redo = list.filter((x) => !rows.includes(x) && (x.refresh || x.fill));
    const skipped = list.filter((x) => !rows.includes(x) && !redo.includes(x)).map((x) => x.id);
    if (!rows.length && !redo.length) {
      fail(skipped.length === 1 ? 'Bu ülkenin durumu zaten var' : 'Bu ülkelerin durumu zaten var', skipped.length === 1 ? 'This country already has a status' : 'These countries already have a status');
    }
    const { fresh, updated, usd, noRate, wrote, fx } = setupCards(s, r, { rows, redo, land });
    if (!wrote) r.readOnly = true;
    // v49 P-11: yeni ulkeler oynayan tarafin renginde, ayni adimda (shared/party-paint.js). Boyama kurulumu dusurmez: yeri kalmayan ulke boyasiz kalir
    const painted = [];
    if (op.paint === true) {
      const was = { ...s.countries };
      for (const step of paintSteps(s, fresh)) {
        const sub = { changed: r.changed, data: {}, kick: [], target: '', title: '', titleEn: '' };
        try { H[step.kind].fn(s, P, step, sub); painted.push(step.code || step.id); } catch (e) { if (!e || !e.expose) throw e; }
      }
      oneCountryStamp(s, was);
    }
    const all = [...fresh, ...redo.map((x) => x.id)];
    const n = all.length === 1 ? govName(s, all[0]) : { tr: `${all.length} ülke`, en: `${all.length} countries` };
    r.target = all.length === 1 ? all[0] : '';
    setTitle(r, n.tr, n.en);
    if (!fresh.length) r.fields = [redo.some((x) => x.refresh) ? 'refresh' : 'fill']; // geri al etiketi (panels/log.js)
    r.data = { created: fresh, ...(updated.length ? { updated } : {}), ...(usd.length ? { usd } : {}), ...(noRate.length ? { noRate } : {}), ...(skipped.length ? { skipped } : {}), ...(painted.length ? { painted } : {}), ...(fx ? { fx } : {}) };
  } };

  // { id, party: taraf | null }: kurulmus ulkeyi kim oynuyor (shared/gov-players.js playerChange)
  // { list: [{ id, party }] } (SPEC-v46 Y6, masanin "Ülkesine bağla" onerisi): birden cok ulkenin oynayani tek adimda. Once hepsi dogrulanir.
  H['gov:player'] = { admin: true, fn(s, P, op, r) {
    const many = op.list !== undefined;
    const list = many ? op.list : [{ id: op.id, party: op.party }];
    if (!Array.isArray(list) || !list.length || list.length > SETUP_MAX || !list.every(isObj) || new Set(list.map((x) => x.id)).size !== list.length) fail('Ülke listesi geçersiz', 'The country list is invalid');
    const draft = { ...s, govs: { ...cardsOf(s) } };
    const changed = new Map();
    for (const { id, party } of list) {
      const old = typeof id === 'string' && isGovKey(id) && hasOwn(cardsOf(s), id) ? s.govs[id] : null;
      if (!old) fail('Ülke durumu bulunamadı', 'Country status not found');
      const play = playerChange(draft, id, checkParty(s, party));
      const { delegation: _d, ...rest } = old; // eslint-disable-line no-unused-vars
      if (play.delegation) checkPartyCount(play.delegation.profiles.length);
      const card = normalizeGov({ ...rest, ...(play.delegation ? { delegation: play.delegation } : {}) }, id);
      if (!card || !sameContent(old, card)) draft.govs[id] = card ? stampGov(old, card, Date.now()) : null; // yalniz delegasyonu olan kart bosalir
      draft.factions = withFactions(draft.factions, play.factions);
      for (const f of play.factions) changed.set(f.id, f);
    }
    const first = list[0].id;
    const n = many ? { tr: `${list.length} ülke`, en: list.length === 1 ? '1 country' : `${list.length} countries` } : govName(s, first);
    r.target = many ? '' : first;
    setTitle(r, n.tr, n.en);
    const moved = list.map((x) => x.id).filter((id) => draft.govs[id] !== s.govs[id]);
    r.data = many ? { changed: moved } : { gov: draft.govs[first] };
    if (!moved.length && !changed.size) { r.readOnly = true; return; }
    for (const id of moved) { putGov(s, id, draft.govs[id]); r.changed.govs.add(id); }
    if (!many && draft.govs[first]) r.data.gov = s.govs[first];
    s.factions = draft.factions;
    for (const id of changed.keys()) r.changed.factions.add(id);
  } };
}

// SPEC-v42 2.4: giris ekleme, baglama, tasima, cikarma ve kabine degisikliginden sonra (kayit donusu haric; but: dokunulmayan kartlar)
export function followPlayers(s, r, before, but = []) {
  const c = r.changed;
  if (!isObj(s.govs) || !(c.factions.size || c.profiles.size || c.groups.size)) return;
  for (const [id, profiles] of followMembers(before, s)) {
    if (but.includes(id)) continue;
    const old = s.govs[id];
    const { delegation: _d, ...rest } = old; // eslint-disable-line no-unused-vars
    const groups = old.delegation ? old.delegation.groups || [] : [];
    const card = normalizeGov({ ...rest, ...(profiles.length || groups.length ? { delegation: { profiles, groups } } : {}) }, id);
    if (card && sameContent(old, card)) continue;
    putGov(s, id, card ? stampGov(old, card, Date.now()) : null);
    c.govs.add(id);
  }
}
