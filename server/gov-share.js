// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Toprakla birlikte ulke durumunun paylasilmasi: sunucu yazimi
// (docs/SPEC-v41.md 4). Hesap shared/gov-share.js'te (pencere onizlemesi ayni islev); burada dogrulama, tavanlar ve yazim var.
// - gov:share: tek basina ya da country:batch adimi (sonuc hemen; haritasi da hemen degisen devletlerde).
// - settleShares: yayin bekleyen devirler (ulke taslagindaki pending.govShare) yayinla ayni islemde; server/gov-join.js cagirir.
// Payi yazili kayit (elle gov:share, eski taslaklar) kendi payiyla islenir. SPEC-v46 2: toprak degisikliginin payini server/land.js bulur ve
// writeShare ile yazar; istemcinin notu (elle kaydirilan pay, kapali kutu) ona birakilir.
import { normalizeGov, fitLedger, isGovKey, isStateKey, offMap } from '../shared/gov.js';
import { canSeeEntity } from '../shared/visibility.js';
import { PUBLIC_VIEWER } from '../shared/public-viewer.js';
import { normalizeShare, isShareNote } from '../shared/share-entry.js';
import { sharePlan } from '../shared/gov-share.js';
import { fail, isObj, hasOwn, setTitle, sameContent } from './ops-helpers.js';
import { putGov, govName, stampGov, checkCaps } from './ops-gov.js';

const govsOf = (s) => (isObj(s.govs) ? s.govs : {});

// Sahip: ulke kodu ya da var olan devlet ogesi
export function sideOk(s, id) {
  if (typeof id !== 'string' || !isGovKey(id)) return false;
  if (!isStateKey(id)) return true;
  const it = (s.items || []).find((x) => x.id === id);
  return !!it && it.type === 'polygon' && it.kind === 'state';
}

// Defter satirina yazilacak ad. Defteri oteki ulkenin delegasyonu okur: herkese acik olmayan devletin adi yazilmaz (''), ulkenin yalniz
// masada ya da secili girislerde duran yeni adi yerine bilinen adi yazilir.
export function ledgerName(s, id) {
  const ent = isStateKey(id) ? s.items.find((x) => x.id === id) : isObj(s.countries) ? s.countries[id] : null;
  const open = !ent || canSeeEntity(PUBLIC_VIEWER, ent, s.layers.find((l) => l.id === ent.layerId));
  if (open) return govName(s, id).tr;
  return isStateKey(id) ? '' : govName({ items: [] }, id).tr;
}

// Tek devir. Once hesap ve dogrulama, sonra yazim: hata firlatirsa oturum degismemistir. Doner: { from, into, card, receiver, money,
// facilities: gecen tesis sayisi, shock? } ya da null (paylasilacak sey yok)
export function applyShare(s, r, raw) {
  const entry = normalizeShare(raw);
  if (!entry || !sideOk(s, entry.from) || !(sideOk(s, entry.into) || (entry.into === '' && isShareNote(entry)))) fail('Ülke durumu paylaşılamadı: ülke ya da pay geçersiz', 'The country status could not be shared: the country or the share is invalid');
  const { from, into } = entry;
  if (entry.whole && !isStateKey(from) && !offMap(s, from)) {
    fail('Ülke durumunun tamamı yalnız haritadan kalkan ülkeden geçer', 'The whole country status only goes over from a country that leaves the map');
  }
  if (isShareNote(entry)) { if (r.land) r.land.notes.push(entry); return null; }
  if (entry.born && !isStateKey(into)) delete entry.born;
  const done = writeShare(s, r, entry, { note: { from: ledgerName(s, from), into: ledgerName(s, into) } });
  if (!done) return null;
  if (r.land) r.land.done.push({ from, into, had: done.plan.had, got: done.plan.got });
  return done.out;
}

// Dogrulanmis devrin hesabi ve yazimi. opts: sharePlan'inki (note, giver). Doner: { plan, out: istemciye giden ozet } ya da null
export function writeShare(s, r, entry, opts) {
  const { from, into } = entry;
  const plan = sharePlan(s, entry, opts);
  if (!plan) return null;
  const now = Date.now();
  const cards = [];
  for (const [id, next] of Object.entries(plan.govs)) {
    const old = hasOwn(govsOf(s), id) && isObj(s.govs[id]) ? s.govs[id] : null;
    const card = normalizeGov(next, id);
    if (!card || (old && sameContent(old, card))) continue;
    const done = fitLedger(stampGov(old, card, now));
    checkCaps(s, old, done);
    cards.push([id, done]);
  }
  for (const [id, card] of cards) { putGov(s, id, card); r.changed.govs.add(id); }
  if (plan.facilities.length || plan.paid.length) {
    s.items = plan.items;
    for (const id of [...plan.facilities, ...plan.paid]) r.changed.items.add(id);
  }
  if (plan.links) {
    const { factions, parties, govs, ties, crises } = plan.links;
    if (parties.length) { s.factions = factions; for (const id of parties) r.changed.factions.add(id); }
    for (const [id, card] of govs) { putGov(s, id, card); r.changed.govs.add(id); }
    if (ties && JSON.stringify(ties) !== JSON.stringify(s.settings.ties)) { s.settings = { ...s.settings, ties }; r.changed.session = true; }
    if (crises && crises !== s.settings.crises) { s.settings = { ...s.settings, crises }; r.changed.session = true; }
  }
  if (!cards.length && !plan.facilities.length) return null;
  return { plan, out: { from, into, card: plan.card, receiver: plan.receiver, money: plan.money && plan.receiver, facilities: plan.facilities.length, ...(plan.shock ? { shock: plan.shock } : {}) } };
}

export function registerGovShareOps(H) {
  // { from, into, share (0-1), items? (alandaki tesisler), shock?, whole?, born? } ya da toprak adiminin notu { from, into, was, want, keep?,
  // shock? } (shared/share-entry.js): yalniz Kriz Masasi
  // { hold: true }: bu islemde toprak degisse de ulke durumlari oynamaz
  H['gov:share'] = { admin: true, fn(s, P, op, r) {
    if (op.hold === true) { if (r.land) r.land.hold = true; r.readOnly = true; r.data = { shared: [] }; return; }
    const out = applyShare(s, r, { ...op, n: 1 });
    r.target = op.from;
    const a = govName(s, op.from);
    const b = govName(s, op.into);
    setTitle(r, `${a.tr} → ${b.tr}`, `${a.en} → ${b.en}`);
    if (!out) { r.readOnly = true; r.data = { shared: [] }; return; }
    r.data = { shared: [out] };
  } };
}
