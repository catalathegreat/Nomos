// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 2.4: kronolojiye giren islemlerin gunlukteki izi.
// Gunluk kaydinin istege bagli `mark` alani: { land?: [kimlik...], tr?, en?, gov?, d?, off? }
//   land: yayindaki siniri degisen ulke, il ve devlet ogeleri (ilin eski ve yeni sahibi de); taslak degisiklik yayina kadar yazilmaz
//   tr, en: hazir olayin ya da secimin metni; gov: secimin ulkesi; d: o gunku oyun tarihi; off: kacinci geri alma (sayi; yeniden
//   yapinca en son geri alinan kalkar)
// Isaretli kayit ve anlasmalarin imza ile bitis kaydi gunluk dolunca en son atilir. Gunluk yalniz Kriz Masasina gider.
import { isOwnerValue, isProvinceCode, baseOwnerOf } from '../shared/admin1.js';
import { normalizeGameDate } from '../shared/schema.js';

const LAND_MAX = 40; // bir kayitta saklanan kimlik
const KEEP_MAX = 400; // gunluk doluyken korunan en cok isaretli kayit
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a, b) => a === b || JSON.stringify(a) === JSON.stringify(b);

// Islemden once ve sonra yayindaki toprak: degisen kayitlarin kimlikleri. before: { items, countries } (sig kopya)
function landOf(s, r, before) {
  const out = new Set();
  const shown = (ov) => (isObj(ov) && !ov.draftOnly ? [ov.geometry ?? null, ov.hidden === true, ov.owner || ''] : [null, false, '']);
  for (const code of r.changed.countries) {
    const [a, b] = [shown((before.countries || {})[code]), shown(s.countries[code])];
    if (a.every((v, i) => same(v, b[i]))) continue;
    out.add(code);
    if (isProvinceCode(code)) for (const x of [a, b]) { const o = x[2] || baseOwnerOf(code, s.settings); if (o) out.add(o); }
  }
  if (r.changed.items.size) {
    const state = (it) => it && it.type === 'polygon' && it.kind === 'state' && r.changed.items.has(it.id);
    const old = new Map(before.items.filter(state).map((it) => [it.id, it.geometry]));
    for (const it of s.items) if (state(it)) { if (!old.has(it.id) || !same(old.get(it.id), it.geometry)) out.add(it.id); old.delete(it.id); }
    for (const id of old.keys()) out.add(id);
  }
  return [...out].slice(0, LAND_MAX);
}

// applyOp yeni kaydi yazmadan once cagirir. Geri ya da ileri almada asil kaydin izi kapanir ya da acilir
export function markEntry(s, r, entry, before) {
  const step = entry.action === 'history:undo' || entry.action === 'history:redo';
  if (step || entry.action === 'snapshot:restore' || entry.action === 'backup:restore') {
    const off = entry.action === 'history:undo';
    const log = Array.isArray(s.log) ? s.log : [];
    if (!step || !entry.of) return;
    // Oteki masanin ayni baslikli islemi degil; geri alinan en sondaki, ileri alinan en son geri alinandir (off sirasi)
    const mine = (e) => isObj(e.mark) && e.by === entry.by && e.action === entry.of.action && e.title === entry.title;
    const last = log.reduce((n, e) => (mine(e) && e.mark.off ? Math.max(n, Number(e.mark.off)) : n), 0);
    const at = log.findLastIndex((e) => mine(e) && (off ? !e.mark.off : last > 0 && Number(e.mark.off) === last));
    if (at >= 0) { const { off: _o, ...m } = log[at].mark; log[at] = { ...log[at], mark: off ? { ...m, off: last + 1 } : m }; } // eslint-disable-line no-unused-vars
    return;
  }
  const land = r.changed.countries.size || r.changed.items.size ? landOf(s, r, before) : [];
  if (!land.length && !r.mark) return;
  const d = normalizeGameDate(s.settings && s.settings.gameDate);
  entry.mark = { ...(land.length ? { land } : {}), ...r.mark, ...(d ? { d } : {}) };
}

const keeps = (e) => !!e && (!!e.mark || e.action === 'pact:sign' || e.action === 'pact:end');
export function trimLog(log, max) {
  while (log.length > max) {
    const at = log.findIndex((e) => !keeps(e));
    log.splice(at < 0 || at > KEEP_MAX ? 0 : at, 1);
  }
}

// Proje dosyasindan gelen iz; gecersizse null
export function cleanMark(raw) {
  if (!isObj(raw)) return null;
  const text = (v) => (typeof v === 'string' ? v.slice(0, 400) : '');
  const land = (Array.isArray(raw.land) ? raw.land : []).filter((x) => isOwnerValue(x) || isProvinceCode(x)).slice(0, LAND_MAX);
  const d = normalizeGameDate(raw.d);
  const [tr, en] = [text(raw.tr) || text(raw.en), text(raw.en) || text(raw.tr)];
  if (!land.length && !tr) return null;
  return { ...(land.length ? { land } : {}), ...(tr ? { tr, en } : {}), ...(tr && isOwnerValue(raw.gov) ? { gov: raw.gov } : {}), ...(d ? { d } : {}), ...(Number.isSafeInteger(raw.off) && raw.off > 0 ? { off: raw.off } : {}) };
}
