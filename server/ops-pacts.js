// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). Anlasmalar ve kararlar ile yaklasan isler (docs/SPEC-v44.md 2.1, 2.2):
//   pact:sign    { type, sides, targets?, text?, visibility?, end?, apply? }  taraf iliskisi ve ulkeler arasi bag ayni islemde (apply: false dokunmaz)
//   pact:update  { id, text?, end?, visibility? }   pact:end { id, apply? }   pact:delete { id } (yalniz kayit; iliski ve bag kalir)
//   agenda:add   { date, text } | { date, itemId, to: { lat, lng } }          agenda:remove { id }   agenda:move { id } (ikonu varis yerine tasir)
// Hepsi yalniz Kriz Masasi, her biri tek geri al adimi. Kural: once dogrulama, sonra yazim. Ne degisecegi shared/pacts-plan.js'te (pencere ayni
// islevi okur). Bu arada oteki masada silinen kayitta bitir, sil ve tasi sessizce bir sey degistirmez.
import { newId, normalizeGameDate, formatGameDate } from '../shared/schema.js';
import { isOwnerValue, isItemOwner } from '../shared/admin1.js';
import { relationKey, DEFAULT_RELATION } from '../shared/units.js';
import { removeTie } from '../shared/ties.js';
import { pactKind, normalizePact, prunePacts, sideOf, PACTS_MAX, PACT_TEXT_MAX } from '../shared/pacts.js';
import { pactEffects, pactEndEffects } from '../shared/pacts-plan.js';
import { normalizeAgenda, AGENDA_MAX, AGENDA_TEXT_MAX } from '../shared/agenda.js';
import { editStamp } from '../shared/edit-stamp.js';
import { haversineKm } from '../shared/strike.js';
import { fail, isObj, hasOwn, setTitle, normalizeSettings, checkTextFields, existingProfileIds, existingGroupIds } from './ops-helpers.js';
import { nextTies, ownerExists } from './ops-gov-ties.js';
import { govName } from './ops-gov.js';

const settingsOf = (s) => (isObj(s.settings) ? s.settings : {});
const listOf = (s, key) => { const v = settingsOf(s)[key]; return Array.isArray(v) ? v : []; };
const todayOf = (s) => normalizeGameDate(settingsOf(s).gameDate);
function write(s, r, patch) {
  s.settings = normalizeSettings(patch, settingsOf(s)); // bos liste alani kaldirir
  r.changed.session = true;
}
// Gunluk ve geri al basligi: "Ateşkes (Mavi Ordu, Kızıl Ordu)"; ucten fazla tarafta sayi
function titled(s, r, p) {
  const k = p ? pactKind(p.kind) : null;
  if (!k) { setTitle(r, 'Anlaşma', 'Agreement'); return; }
  const names = [...p.sides, ...(p.targets || [])].map((id) => { const x = sideOf(s, id); return !x ? null : x.owner ? govName(s, id) : { tr: x.name, en: x.nameEn }; }).filter(Boolean);
  const tail = (lang) => (!names.length ? '' : ` (${names.slice(0, 3).map((n) => n[lang]).join(', ')}${names.length > 3 ? ` +${names.length - 3}` : ''})`);
  setTitle(r, k.label + tail('tr'), k.labelEn + tail('en'));
}

// Iliski ve bag degisikliklerini yazar; on: imza, degilse sona erme
function applyEffects(s, r, eff, on) {
  if (eff.relations.length) {
    const relations = { ...s.relations };
    for (const x of eff.relations) { const k = relationKey(x.a, x.b); if (x.relation === DEFAULT_RELATION) delete relations[k]; else relations[k] = x.relation; }
    s.relations = relations;
    r.changed.relations = true;
  }
  if (!eff.ties.length) return {};
  let ties = settingsOf(s).ties || null;
  for (const t of eff.ties) ties = on ? nextTies(ties, { a: t.a, b: t.b, type: t.kind, on: true, at: todayOf(s) }) : removeTie(ties, t);
  return { ties };
}

function cleanSides(s, raw, min, what) {
  const ids = raw === undefined || raw === null ? [] : raw;
  if (!Array.isArray(ids) || !ids.every(isOwnerValue)) fail('Taraf listesi geçersiz', 'The list of sides is invalid');
  const out = [...new Set(ids)];
  for (const id of out) {
    const x = sideOf(s, id);
    if (!x || (x.owner && !ownerExists(s, id))) fail(isItemOwner(id) ? 'Taraf bulunamadı' : 'Ülke bulunamadı', isItemOwner(id) ? 'Party not found' : 'Country not found');
  }
  if (out.length < min) fail(...what);
  return out;
}
// Bitis gunu: '' ya da null suresiz
function cleanEnd(s, v) {
  if (v === undefined || v === null || v === '') return null;
  const d = normalizeGameDate(v);
  if (!d) fail('Bitiş tarihi geçersiz', 'The end date is invalid');
  const today = todayOf(s);
  if (!today) fail('Bitiş tarihi için önce oyun tarihini girin', 'Enter the game date first to set an end date');
  if (d <= today) fail('Bitiş tarihi oyun tarihinden sonra olmalı', 'The end date must be after the game date');
  return d;
}
const cleanVis = (s, p) => prunePacts([p], existingProfileIds(s), existingGroupIds(s))[0];

export function registerPactOps(H) {
  H['pact:sign'] = { admin: true, fn(s, P, op, r) {
    const k = pactKind(op.type);
    if (!k) fail('Geçersiz anlaşma türü', 'Invalid kind of agreement');
    checkTextFields(op, [['text', 'Metin', 'Text', PACT_TEXT_MAX]]);
    const sides = cleanSides(s, op.sides, k.min, k.aim ? ['Uygulayanı seçin', 'Choose who imposes it'] : ['En az iki taraf seçin', 'Choose at least two sides']);
    const targets = k.aim ? cleanSides(s, op.targets, 1, ['Hedefi seçin', 'Choose the target']) : [];
    if (targets.some((id) => sides.includes(id))) fail('Aynı taraf hem uygulayan hem hedef olamaz', 'The same side cannot be both the imposer and the target');
    const list = listOf(s, 'pacts');
    if (list.length >= PACTS_MAX) fail(`En çok ${PACTS_MAX} anlaşma saklanabilir; önce eskilerden birini silin`, `At most ${PACTS_MAX} agreements can be kept; delete an old one first`);
    const end = cleanEnd(s, op.end);
    const today = todayOf(s);
    const raw = normalizePact({ id: newId('pa'), kind: k.key, sides, targets, text: op.text, visibility: op.visibility, ...(today ? { at: today } : {}), ...(end ? { end } : {}), ...(op.apply === false ? { free: true } : {}) });
    if (!raw) fail('Kararın metnini yazın ya da ilgili bir taraf seçin', 'Write the text of the decision or choose a side it concerns');
    const pact = cleanVis(s, raw);
    const eff = pact.free ? { relations: [], ties: [] } : pactEffects(s, pact);
    const extra = applyEffects(s, r, eff, true);
    write(s, r, { ...extra, pacts: [...list, pact] });
    r.target = pact.id;
    titled(s, r, pact);
    r.data = { pact, relations: eff.relations.length, ties: eff.ties.length };
  } };

  // Suren ya da sona ermis anlasmanin metni, bitis gunu ve gorunurlugu. Taraflar ve tur degismez: yenisi imzalanir
  H['pact:update'] = { admin: true, fn(s, P, op, r) {
    const list = listOf(s, 'pacts');
    const old = list.find((p) => p.id === op.id);
    if (!old) fail('Anlaşma bulunamadı', 'Agreement not found');
    // SPEC-v46 Y7: ifStamp pencerenin acildigi andaki kaydin ozeti (shared/edit-stamp.js)
    if (op.ifStamp !== undefined && op.ifStamp !== editStamp(old)) {
      fail('Bu anlaşma öteki masada değişti; pencere güncel hâliyle açık kaldı, bakıp yeniden kaydedin', 'This agreement changed at the other desk; the window stays open with the current record, check it and save again');
    }
    checkTextFields(op, [['text', 'Metin', 'Text', PACT_TEXT_MAX]]);
    const next = { ...old };
    if (op.text !== undefined) next.text = op.text;
    if (op.visibility !== undefined) next.visibility = op.visibility;
    if (op.end !== undefined && (op.end || null) !== (old.end || null)) next.end = cleanEnd(s, op.end);
    const pact = normalizePact(next);
    if (!pact) fail('Kararın metni boş olamaz', 'The text of the decision cannot be empty');
    r.target = old.id;
    titled(s, r, old);
    r.data = { pact };
    const kept = cleanVis(s, pact);
    if (JSON.stringify(kept) === JSON.stringify(old)) { r.readOnly = true; return; }
    write(s, r, { pacts: list.map((p) => (p === old ? kept : p)) });
    r.data = { pact: kept };
  } };

  H['pact:end'] = { admin: true, fn(s, P, op, r) {
    const list = listOf(s, 'pacts');
    const old = list.find((p) => p.id === op.id);
    r.target = typeof op.id === 'string' ? op.id.slice(0, 40) : '';
    titled(s, r, old);
    if (!old || old.over) { r.readOnly = true; r.data = { relations: 0, ties: 0 }; return; }
    const eff = op.apply === false ? { relations: [], ties: [] } : pactEndEffects(s, old);
    const extra = applyEffects(s, r, eff, false);
    write(s, r, { ...extra, pacts: list.map((p) => (p === old ? { ...p, over: todayOf(s) || true } : p)) });
    r.data = { relations: eff.relations.length, ties: eff.ties.length };
  } };

  H['pact:delete'] = { admin: true, fn(s, P, op, r) {
    const list = listOf(s, 'pacts');
    const old = list.find((p) => p.id === op.id);
    r.target = typeof op.id === 'string' ? op.id.slice(0, 40) : '';
    titled(s, r, old);
    r.data = {};
    if (!old) { r.readOnly = true; return; }
    write(s, r, { pacts: list.filter((p) => p !== old) });
  } };

  H['agenda:add'] = { admin: true, fn(s, P, op, r) {
    const date = normalizeGameDate(op.date);
    if (!date) fail('Hatırlatma için geçerli bir gün seçin', 'Choose a valid day for the reminder');
    const list = listOf(s, 'agenda');
    if (list.length >= AGENDA_MAX) fail(`En çok ${AGENDA_MAX} hatırlatma olabilir; önce birini silin`, `There can be at most ${AGENDA_MAX} reminders; delete one first`);
    let raw;
    if (hasOwn(op, 'itemId') && op.itemId !== undefined) {
      const it = s.items.find((x) => x.id === op.itemId);
      if (!it || it.type !== 'marker' || !it.geometry || it.geometry.type !== 'Point') fail('Birlik bulunamadı', 'Unit not found');
      const to = isObj(op.to) ? [op.to.lng, op.to.lat] : null;
      const [lng, lat] = it.geometry.coordinates;
      raw = { itemId: it.id, to, ...(to && to.every(Number.isFinite) ? { km: haversineKm({ lat, lng }, op.to) } : {}) };
      setTitle(r, it.title, it.titleEn, it.type);
    } else {
      checkTextFields(op, [['text', 'Hatırlatma', 'Reminder', AGENDA_TEXT_MAX]]);
      raw = { text: op.text };
      const text = typeof op.text === 'string' ? op.text.trim() : '';
      setTitle(r, text, text);
    }
    const entry = (normalizeAgenda([{ id: newId('ag'), date, ...raw }]) || [])[0];
    if (!entry || (raw.itemId && !entry.itemId)) fail(...(raw.itemId ? ['Varış yeri geçersiz', 'The destination is invalid'] : ['Hatırlatmanın metnini yazın', 'Write the text of the reminder']));
    write(s, r, { agenda: [...(entry.itemId ? list.filter((x) => x.itemId !== entry.itemId) : list), entry] }); // ikonun tek varisi olur: yenisi eskisinin yerine
    r.target = entry.id;
    r.data = { entry };
  } };

  H['agenda:remove'] = { admin: true, fn(s, P, op, r) {
    const list = listOf(s, 'agenda');
    const old = list.find((x) => x.id === op.id);
    r.target = typeof op.id === 'string' ? op.id.slice(0, 40) : '';
    setTitle(r, (old && old.text) || 'Hatırlatma', (old && old.text) || 'Reminder');
    r.data = {};
    if (!old) { r.readOnly = true; return; }
    write(s, r, { agenda: list.filter((x) => x !== old) });
  } };

  H['agenda:move'] = { admin: true, fn(s, P, op, r, ctx) {
    const list = listOf(s, 'agenda');
    const old = list.find((x) => x.id === op.id && x.itemId);
    if (!old) { r.target = ''; setTitle(r, 'Hatırlatma', 'Reminder'); r.readOnly = true; r.data = {}; return; }
    const today = todayOf(s);
    if (!today || old.date > today) fail(`Birlik ${formatGameDate(old.date)} günü varır`, `The unit arrives on ${formatGameDate(old.date)}`);
    H['item:update'].fn(s, P, { id: old.itemId, patch: { geometry: { type: 'Point', coordinates: old.to } } }, r, ctx); // birlik silindiyse burada reddedilir
    write(s, r, { agenda: list.filter((x) => x !== old) });
  } };
}
