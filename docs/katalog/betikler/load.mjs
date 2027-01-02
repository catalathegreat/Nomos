// Kalibrasyon: arastirma dosyalarini yukle, dogrula, combatValue hesapla.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Depo koku betigin kendi konumundan (docs/katalog/betikler -> uc ust): calisma agaci ya da ana depo fark etmez
export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const units = await import(pathToFileURL(path.join(ROOT, 'shared/units.js')).href);
export const { UNIT_CATEGORIES, combatValue } = units;
const DIR = path.join(ROOT, 'docs/katalog/arastirma');
// v21: kategoriler yalniz shared/units.js'ten gelir (kamikaze IHA ve ucak gemisi dahil); her kategorinin arastirma dosyasi olmali
export const CATS = UNIT_CATEGORIES.map((c) => c.key);
export const CAT = Object.fromEntries(UNIT_CATEGORIES.map((c) => [c.key, c]));
// v22: hava grubu kurallari uygulamanin kendisinden (shared/airwing.js): hangi kategori gemiye biner, azami kapasite, gemi
// satirinda en cok kac tur. tools/katalog_uret.mjs ve ikonun "Onerilen hava grubunu ekle" dugmesi ayni sabitleri kullanir
const airwing = await import(pathToFileURL(path.join(ROOT, 'shared/airwing.js')).href);
export const { EMBARK_CATEGORIES, AIR_WING_MAX_LIMIT, EMBARKED_LINES_MAX } = airwing;
// tools/katalog_uret.mjs KATALOG_ID_RE ile ayni
const KATALOG_ID_RE = /^[a-z0-9-]{1,80}$/;

export function loadAll(dir = DIR) {
  const out = {};
  for (const k of CATS) {
    const f = path.join(dir, k + '.json');
    out[k] = JSON.parse(fs.readFileSync(f, 'utf8'));
  }
  return out;
}

// v22: ucak gemisinin onerilen hava grubunda gecerli kategoriler (shared/airwing.js EMBARK_CATEGORIES)
export const WING_CATS = EMBARK_CATEGORIES;

// opts.wingRefs: suggestedWing kimliklerini katalogda ara. build.mjs kalibrasyon eklemelerinden (fighter-a-6e gibi)
// sonra true ile cagirir; arastirma dosyalarini tek basina dogrulayan dump.mjs kimlik aramasini atlar.
export function validate(all, opts = {}) {
  const errs = [];
  const ids = new Map();
  const anchors = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/katalog/capalar.json'), 'utf8'));
  for (const k of CATS) {
    const attrs = CAT[k].attrs;
    for (const r of all[k]) {
      const e = (m) => errs.push(`${k} ${r.id}: ${m}`);
      if (!/^[a-z0-9-]+$/.test(r.id || '')) e('id bicimi');
      if (!r.id.startsWith(k.replace(/_/g, '-') + '-')) e('id oneki');
      if (ids.has(r.id)) e('id tekrar ' + ids.get(r.id)); else ids.set(r.id, k);
      if (r.category !== k) e('category');
      if (!['west', 'east'].includes(r.bloc)) e('bloc');
      if (!/^[A-Z]{2}$/.test(r.origin || '')) e('origin');
      const ks = Object.keys(r.scores || {});
      if (ks.length !== attrs.length || !attrs.every((a) => ks.includes(a))) e('scores anahtar ' + ks.join(','));
      for (const a of attrs) { const v = r.scores?.[a]; if (!Number.isInteger(v) || v < 0 || v > 100) e('puan ' + a + '=' + v); }
      if (typeof r.multiplier !== 'number' || r.multiplier < 0.1 || r.multiplier > 5) e('multiplier');
      if (['radar', 'infantry', 'militia', 'special_forces', 'hq', 'logistics', 'ew', 'loitering_munition'].includes(k) && r.multiplier !== 1) e('carpan 1 olmali');
      if (typeof r.rangeKm !== 'number' || r.rangeKm < 0 || r.rangeKm > 20000) e('rangeKm');
      if (!Number.isInteger(r.serviceFrom) || r.serviceFrom < 1930 || r.serviceFrom > 2026) e('serviceFrom ' + r.serviceFrom);
      if (r.serviceTo !== null && (!Number.isInteger(r.serviceTo) || r.serviceTo < r.serviceFrom || r.serviceTo > 2026)) e('serviceTo ' + r.serviceTo);
      for (const f of ['name', 'nameEn', 'desc', 'descEn']) {
        const s = r[f];
        if (!s || typeof s !== 'string') { e(f + ' bos'); continue; }
        if (/[\u2014\u2018\u2019\u201C\u201D\u200B-\u200D\u2060\uFEFF]/.test(s)) e(f + ' yasak karakter');
        if (f.startsWith('desc') && s.length > 220) e(f + ' uzun ' + s.length);
        // STANDART 5: tanimda teknik sayi yok (hiz sinifi, kalibre, agirlik); duman takiminin yasakli sozcugu (round) yok
        if (f.startsWith('desc') && /\bMach\b|\d\s?mm\b|\d\s?(inç|inch|ton|tonluk|tonne)\b|\d[.,]?\d*-(inch|ton)\b|\d\s?(knot|km\/h|kg|hp)\b/i.test(s)) e(f + ' teknik sayi');
        if (f === 'descEn' && /\b[Rr]ounds?\b/.test(s)) e(f + ' yasakli sozcuk round');
        if (f.startsWith('name') && s.length > 120) e(f + ' uzun');
      }
      if (!Array.isArray(r.sources) || !r.sources.some((u) => /^https:\/\//.test(u))) e('sources');
      if (r.rationale && r.rationale.length > 300) e('rationale uzun ' + r.rationale.length);
      if (r.variantOf && !all[k].some((x) => x.id === r.variantOf)) e('variantOf yok ' + r.variantOf);
      // v22: ucak gemisinin hava grubu (STANDART carrier, airWingMax ve suggestedWing). Yalniz carrier kaydinda, orada zorunlu.
      const wingFields = ['airWingMax', 'suggestedWing', 'wingRationale'];
      if (k !== 'carrier') { for (const f of wingFields) if (f in r) e(f + ' yalniz carrier kaydinda'); continue; }
      if (!Number.isInteger(r.airWingMax) || r.airWingMax < 0 || r.airWingMax > AIR_WING_MAX_LIMIT) e('airWingMax ' + r.airWingMax);
      if (!r.wingRationale || typeof r.wingRationale !== 'string') e('wingRationale bos');
      else {
        if (r.wingRationale.length > 300) e('wingRationale uzun ' + r.wingRationale.length);
        if (/[—‘’“”​-‍⁠﻿]/.test(r.wingRationale)) e('wingRationale yasak karakter');
      }
      if (!Array.isArray(r.suggestedWing)) { e('suggestedWing dizi degil'); continue; }
      // Uygulama kopyasi bos diziyi reddeder (tools/katalog_uret.mjs); ikondaki gemi satiri en cok EMBARKED_LINES_MAX tur tasir
      if (!r.suggestedWing.length) e('suggestedWing bos');
      if (r.suggestedWing.length > EMBARKED_LINES_MAX) e('suggestedWing ' + r.suggestedWing.length + ' tur > ' + EMBARKED_LINES_MAX);
      let toplam = 0;
      const gorulen = new Set();
      for (const w of r.suggestedWing) {
        const ks2 = Object.keys(w || {});
        if (ks2.length !== 2 || !ks2.includes('catalogId') || !ks2.includes('count')) { e('suggestedWing oge anahtar ' + ks2.join(',')); continue; }
        if (!KATALOG_ID_RE.test(String(w.catalogId || ''))) e('suggestedWing kimlik bicimi ' + w.catalogId);
        if (!Number.isInteger(w.count) || w.count < 1 || w.count > AIR_WING_MAX_LIMIT) e('suggestedWing adet ' + w.catalogId + '=' + w.count);
        else toplam += w.count;
        if (gorulen.has(w.catalogId)) e('suggestedWing tekrar ' + w.catalogId); else gorulen.add(w.catalogId);
        if (!opts.wingRefs) continue;
        // Kimlik baska kategorinin kaydi: fighter, helicopter ya da drone (kamikaze IHA ve bombardiman ucagi gemiden kalkmaz)
        const cat = WING_CATS.find((c) => all[c]?.some((x) => x.id === w.catalogId));
        if (!cat) { e('suggestedWing kimlik yok ya da kategori fighter/helicopter/drone degil ' + w.catalogId); continue; }
        const a = all[cat].find((x) => x.id === w.catalogId);
        // Dislanan (exclude) kayit uygulama kopyasina girmez; oneri ona isaret ederse katalog_uret.mjs reddeder
        if (a.exclude === true) e('suggestedWing dislanan kayit ' + w.catalogId);
        // Donem: hava araci geminin hizmet doneminde hizmette olmali
        const shipTo = r.serviceTo ?? 9999, acTo = a.serviceTo ?? 9999;
        if (a.serviceFrom > shipTo || acTo < r.serviceFrom) e('suggestedWing donem disi ' + w.catalogId);
      }
      if (Number.isInteger(r.airWingMax) && toplam > r.airWingMax) e('suggestedWing toplami ' + toplam + ' > airWingMax ' + r.airWingMax);
    }
  }
  for (const a of anchors) {
    const r = (all[a.category] || []).find((x) => x.id === a.id);
    if (!r) { errs.push('capa yok ' + a.id); continue; }
    for (const [kk, v] of Object.entries(a.scores)) if (Math.abs(r.scores[kk] - v) > 5) errs.push('capa sapma ' + a.id + ' ' + kk);
  }
  return { errs, anchorIds: new Set(anchors.map((a) => a.id)) };
}

export function value(r) { return combatValue(r); }
