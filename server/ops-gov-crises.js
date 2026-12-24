// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Hazir olaylar (docs/SPEC-v42.md 1): gov:crisis ve hazir guncellemenin
// yayiniyla baslayan olaylar (server/prepared.js). Hesap shared/crises-plan.js'te (onizleme ayni islev); burada dogrulama, tavanlar ve yazim var.
// Yalniz Kriz Masasi; tek geri al adimi. Kural: once hepsi dogrulanir, sonra yazilir. Butun rakamlar oyun verisidir.
import { newId } from '../shared/schema.js';
import { normalizeGov, fitLedger, isGovKey } from '../shared/gov.js';
import { crisisKind, CRISIS_SIZES, normalizeStarts, CRISES_MAX, CRISIS_START_MAX, CRISIS_WHY } from '../shared/crises.js';
import { planCrises } from '../shared/crises-plan.js';
import { fail, isObj, hasOwn, setTitle, normalizeSettings } from './ops-helpers.js';
import { ownerExists } from './ops-gov-ties.js';
import { putGov, stampGov, checkCaps, govName } from './ops-gov.js';

const TARGETS_MAX = 600; // shared/gov.js GOVS_MAX
const listOf = (s) => (isObj(s.settings) && Array.isArray(s.settings.crises) ? s.settings.crises : []);
// Olay listesini (ve verilirse kur tablosunu) yazar; bos liste alani kaldirir
export function writeCrises(s, crises, extra = {}) {
  s.settings = normalizeSettings({ ...extra, crises }, isObj(s.settings) ? s.settings : {});
}

// Istekteki olaylar ([{ kind, size, targets }]). Tam dogrulama; kept: pakette zaten duran (artik bulunmasa da kabul edilen) hedefler
export function cleanStarts(s, raw, kept = new Set()) {
  if (!Array.isArray(raw) || !raw.length) fail('Başlatılacak olayı seçin', 'Choose an event to start');
  if (raw.length > CRISIS_START_MAX) fail(`Birlikte en çok ${CRISIS_START_MAX} olay başlatılabilir`, `At most ${CRISIS_START_MAX} events can be started together`);
  return raw.map((x) => {
    const k = isObj(x) ? crisisKind(x.kind) : null;
    if (!k) fail('Geçersiz olay', 'Invalid event');
    if (![1, 2, 3].includes(x.size)) fail(`${k.label}: ağırlık Hafif, Orta ya da Ağır olmalı`, `${k.labelEn}: the weight must be Light, Medium or Severe`);
    const targets = x.targets === undefined || x.targets === null ? [] : x.targets;
    if (!Array.isArray(targets) || targets.length > TARGETS_MAX) fail(`${k.label}: ülke listesi geçersiz`, `${k.labelEn}: the country list is invalid`);
    for (const id of targets) if (!(typeof id === 'string' && isGovKey(id) && (kept.has(id) || ownerExists(s, id)))) fail(`${k.label}: ülke bulunamadı`, `${k.labelEn}: country not found`);
    if (k.scope === 'all' && targets.length) fail(`${k.label} bütün ülkeleri etkiler; ülke seçilmez`, `${k.labelEn} affects every country; no country is chosen`);
    if (k.scope === 'pick' && !targets.length) fail(`${k.label}: en az bir ülke seçin`, `${k.labelEn}: choose at least one country`);
    return normalizeStarts([x])[0];
  });
}

// Olaylarin yazilmaya hazir hali (yazmaz; dogrulama hatasi burada firlar). strict: hicbir ulkeye islemeyen olay butun islemi reddeder
export function prepareCrises(s, starts, { strict = true } = {}) {
  const plan = planCrises(s, starts, { newId: () => newId('cr') });
  const bad = strict ? plan.failed[0] : null;
  if (bad) {
    const k = crisisKind(bad.kind);
    fail(`${k.label} başlatılamadı: ${CRISIS_WHY[bad.why][0]}`, `${k.labelEn} could not start: ${CRISIS_WHY[bad.why][1]}`);
  }
  if ((plan.crises || []).length > CRISES_MAX) fail(`En çok ${CRISES_MAX} olay sürebilir; önce birini bitirin`, `At most ${CRISES_MAX} events can be running; end one first`);
  const now = Date.now();
  const cards = [...plan.govs].map(([id, card]) => {
    const old = s.govs[id];
    const next = fitLedger(stampGov(old, normalizeGov(card, id), now));
    checkCaps(s, old, next);
    return [id, next];
  });
  const begun = starts.filter((x, i) => !plan.failed.some((f) => f.i === i)).map((x) => ({ ...x, targets: x.targets.filter((id) => !plan.skipped.includes(id)) }));
  return { plan, cards, starts: begun };
}
// "Petrol şoku (Ağır): Türkiye, Suriye +2"
function startsText(s, starts, lang) {
  return starts.map((x) => {
    const [k, z] = [crisisKind(x.kind), CRISIS_SIZES.find((y) => y.size === x.size)];
    const ids = x.targets;
    const who = ids.length ? ids.slice(0, 4).map((id) => govName(s, id)[lang]).join(', ') + (ids.length > 4 ? ` +${ids.length - 4}` : '') : (lang === 'en' ? 'every country' : 'bütün ülkeler');
    return `${lang === 'en' ? k.labelEn : k.label}${z ? ` (${lang === 'en' ? z.labelEn : z.label})` : ''}: ${who}`;
  }).join('; ').slice(0, 400);
}
// Yazim: hata firlatmaz. Doner: istemciye giden ozet
export function commitCrises(s, r, { plan, cards, starts }) {
  for (const [id, card] of cards) { putGov(s, id, card); r.changed.govs.add(id); }
  if (plan.codes.length || plan.started.some((x) => x.id)) {
    writeCrises(s, plan.crises, plan.codes.length ? { fx: plan.fx } : {});
    r.changed.session = true;
  }
  if (starts.length) r.mark = { tr: startsText(s, starts, 'tr'), en: startsText(s, starts, 'en') }; // SPEC-v44 2.4: kronoloji
  return {
    started: plan.started, skipped: plan.skipped,
    ...(plan.failed.length ? { failed: plan.failed.map(({ kind, why }) => ({ kind, why })) } : {}),
    ...(plan.codes.length ? { codes: plan.codes } : {}),
    ...(plan.moves.length ? { moves: plan.moves } : {}),
  };
}

export function registerGovCrisisOps(H) {
  // { start: [{ kind, size, targets }] } (en cok 5) ya da { end: id }. Biten olay zaten yoksa (iki masa birden) hicbir sey degismez
  H['gov:crisis'] = { admin: true, fn(s, P, op, r) {
    const ending = hasOwn(op, 'end') && op.end !== undefined;
    if (ending === (hasOwn(op, 'start') && op.start !== undefined)) fail('Geçersiz olay işlemi', 'Invalid event operation');
    const list = listOf(s);
    r.target = '';
    if (ending) {
      if (typeof op.end !== 'string') fail('Geçersiz olay işlemi', 'Invalid event operation');
      const c = list.find((x) => x.id === op.end);
      const k = c ? crisisKind(c.kind) : null;
      setTitle(r, k ? k.label : 'Olay', k ? k.labelEn : 'Event');
      r.fields = ['end'];
      if (!c) { r.readOnly = true; r.data = { crises: list }; return; }
      writeCrises(s, list.filter((x) => x !== c));
      r.changed.session = true;
      r.data = { crises: listOf(s) };
      return;
    }
    const starts = cleanStarts(s, op.start);
    const out = commitCrises(s, r, prepareCrises(s, starts));
    const names = starts.map((x) => crisisKind(x.kind));
    const only = starts.length === 1 && starts[0].targets.length === 1 ? govName(s, starts[0].targets[0]) : null;
    if (only) r.target = starts[0].targets[0];
    setTitle(r, [...new Set(names.map((k) => k.label))].join(', ') + (only ? ` (${only.tr})` : ''), [...new Set(names.map((k) => k.labelEn))].join(', ') + (only ? ` (${only.en})` : ''));
    r.fields = ['start'];
    r.data = { crises: listOf(s), ...out, ...(out.codes ? { fx: s.settings.fx } : {}) };
  } };
}
