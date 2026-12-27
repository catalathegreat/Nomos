// Motor esdegerlik testlerinin ortak dar ayiklamalari (docs/SPEC-v8.md 1). test/v8-esdeger.test.js (9 Kasim motor kopyasi) ve
// test/genel-savas.test.js (8 Kasim oncesi motor) ayni kurallari kullanir: bilerek degisen yerler yalniz burada adlanir.
// Kurgusal MUN kriz oyunu: kartlar rastgele oyun puanlaridir, gercek silah verisi yoktur.
import assert from 'node:assert/strict';
import { unitCategory } from '../../shared/units.js';
import { interceptsMissile } from '../../shared/strike.js';
import { crewOf } from '../../shared/crew.js';

// Bilerek degisen alanlar (SPEC-v8 1): her raporda yazilan summary.outcome
export function narrow(report) {
  const r = v17Words(structuredClone(report));
  delete r.summary.outcome;
  return r;
}

// SPEC-v40 3 (U1): hava savunmasi roket ve fuzeyi onler; eski motor kopyalari onlemez. Denge tasiyan girdi onleme kapali (0) kosar.
// Denge tasimayan girdiye ayar verilemez (rapor bicimi degisir): onlemenin isledigi senaryoda iki motora da ayni girdi, onleyebilen
// kartlarin hava onceligi sifir olarak verilir; roket atesi ve gerisi karsilastirmada kalir. Onlemenin kendisi test/v40-savas.test.js'te
export const noIntercept = (input) => (input.balance ? { ...input, balance: { ...input.balance, missileDefense: 0 } } : input);
export const intercepted = (input, report) => !input.balance && Array.isArray(report.missiles);
export function fairInput(input, simulate) {
  if (input.balance) return noIntercept(input);
  if (!intercepted(input, simulate(structuredClone(input)))) return input;
  return {
    ...input,
    unitTypes: input.unitTypes.map((t) => {
      const cat = unitCategory(t.category);
      return cat && interceptsMissile(cat, 1) ? { ...t, targets: { ...cat.targets, ...(t.targets || {}), air: 0 } } : t;
    }),
  };
}

// SPEC-v49 S-1: uzaktan vurusun ozeti hava grubundan dusen ucagi tablonun sayisiyla yazar (eski motor yuvarlanmis satirdan, gemiyle batani da
// katarak okurdu). Yalniz ozetin o iki cumlesi ayiklanir; sayilar, tablo ve notlar karsilastirmada kalir
export function noDowned(report, input) {
  const cut = (x) => (typeof x === 'string' ? x.replace(/ (?:Hava savunması ve önleme uçakları|Önleme uçakları|Hava savunması) \d+ uçak düşürdü\.| Karşılamaya çıkan \d+ uçak düştü\.| (?:Air defense and interceptors|Interceptors|Air defense) shot down \d+ aircraft\.| \d+ intercepting aircraft (?:was|were) lost\./g, '') : x);
  return report.mode === 'strike' && input.unitTypes.some((u) => u.category === 'carrier') ? { ...report, summary: { ...report.summary, text: cut(report.summary.text), textEn: cut(report.summary.textEn) } } : report;
}

// v17 adlandirma (docs/denetim/paket3b-2026-11-16/v17-adlandirma.md): catisma notlarinda "tur" "adım", "round" "step"
// oldu. Motor kopyasi elle degistirilmez (fixtures README); eski raporun metni burada yeni sozcuklere cevrilir. Yalniz
// metin degisir; sayilar ve yapi ayni kalir.
const V17_WORDS = [
  [/(\d+|\$\{[^}]+\}) turun (\d+) turunda/g, '$1 adımın $2 adımında'],
  [/(\d+)\. turda /g, '$1. adımda '],
  [/ turun /g, ' adımın '],
  [/\b1 round\b/g, '1 step'],
  [/\b(\d+) rounds\b/g, '$1 steps'],
  [/ in round (\d+)/g, ' at step $1'],
];
export function v17Words(v) {
  if (typeof v === 'string') return V17_WORDS.reduce((s, [re, to]) => s.replace(re, to), v);
  if (Array.isArray(v)) return v.map(v17Words);
  if (v && typeof v === 'object') {
    for (const k of Object.keys(v)) v[k] = v17Words(v[k]);
    return v;
  }
  return v;
}

// Bulgu 3 (kirilmayan yanin tablosu esigin ustunde): eski raporda kirilmamis, yok edilmemis bir yan %60 ve ustunde gorunuyorsa
// yeni motor o yanin asagi yuvarlanmis satirlarini birer geri verir. Bu senaryolarda yalniz o yanin "sonra" sayilari (ve
// onlardan turetilen oran, ozet, tur gunlugu) degisebilir; girdi, tohum, animasyon kaydi, notlar ve oteki yanin tablosu ayni
// kalir, satirlar yalniz artar
export function overThreshold(old) {
  return old.mode !== 'strike' && old.sides.some((s) => !s.broken && !s.wiped && s.lossPct >= 60);
}

export function checkThreshold(now, old, label) {
  // Atislar ayni; geri verilen satir bir ikonu "yok edildi" sonundan ya da bir turun dusen ucak listesinden cikarabilir
  const shots = (r) => r.replay && r.replay.rounds.map((x) => ({ shots: x.shots, rest: x.rest }));
  assert.deepEqual(shots(now), shots(old), `${label}: animasyon atislari`);
  if (old.replay) {
    const fixedIds = new Set(old.sides.filter((s) => !s.broken && !s.wiped && s.lossPct >= 60).flatMap((s) => s.units.map((u) => u.itemId)));
    const key = (e) => `${e.itemId}:${e.fate}`;
    const oldEnds = new Set(old.replay.ends.map(key));
    for (const e of now.replay.ends) assert.ok(oldEnds.has(key(e)), `${label}: yeni son yok`);
    for (const e of old.replay.ends) {
      if (!now.replay.ends.some((x) => key(x) === key(e))) assert.ok(e.fate === 'destroyed' && fixedIds.has(e.itemId), `${label}: yalniz duzeltilen yanin yok edilmesi duser`);
    }
    now.replay.rounds.forEach((x, i) => (x.downs || []).forEach((id) => assert.ok((old.replay.rounds[i].downs || []).includes(id), `${label}: dusen ucak`)));
  }
  assert.deepEqual(now.notes, old.notes, `${label}: notlar`);
  assert.equal(now.roundsPlayed, old.roundsPlayed, label);
  now.sides.forEach((s, i) => {
    const o = old.sides[i];
    assert.equal(s.broken, o.broken, label);
    const fixed = !o.broken && !o.wiped && o.lossPct >= 60;
    // Gece dogrulamasi S-2: birim ek alanlari da karsilastirilir. Cephane yalniz atislara bagli (atislar ayni); deneyim ve kayip
    // orani satir sayisina bagli oldugu icin yalniz duzeltilmeyen yanda birebir
    assert.equal(s.wiped, o.wiped, `${label}: wiped`);
    if (!fixed) assert.equal(s.lossPct, o.lossPct, `${label}: oteki yanin kayip orani`);
    s.units.forEach((u, j) => {
      const ou = o.units[j];
      assert.equal(u.itemId, ou.itemId, label);
      assert.equal(u.ammoBefore, ou.ammoBefore, `${label}: ammoBefore`);
      assert.equal(u.ammoAfter, ou.ammoAfter, `${label}: ammoAfter`);
      if (!fixed) assert.equal(u.veteranGain, ou.veteranGain, `${label}: veteranGain`);
    });
    s.units.forEach((u, j) => u.lines.forEach((l, k) => {
      const ol = o.units[j].lines[k];
      assert.equal(l.before, ol.before, label);
      if (fixed) assert.ok(l.after >= ol.after && l.after <= ol.after + 1, `${label}: satir yalniz birer artar`);
      else assert.equal(l.after, ol.after, `${label}: oteki yan ayni`);
    }));
    if (fixed) assert.ok(s.lossPct <= 60, `${label}: duzeltilen yan esigin ustunde degil (${s.lossPct})`);
  });
}


// Analiz 14 Kasim 2026 S-2 ve S-9 (docs/SPEC-v11.md karar 4): "Menzil disi kaldi" notu artik satir basina degil yan basina
// tektir (not siniri bu notlarla dolup "Yedek" ve "Durus" notlarini dusuruyordu) ve en yakin karsi ikonun mesafesi ile ne
// yapilacagini yazar. Ates kurali ve sayilar degismedi. Bu not ailesi iki listeden de cikarilir; kac satiri anlattigi doner
// (eski motor satir basina bir not, yeni motor "N satır" yazar): cagiran iki sayinin esitligini arar
export const rangeNote = (n) => n.tr.startsWith('Menzil dışı kaldı: ');

// Inceleme M-11: not ailesi iki listeden cikarilirken yalniz satir SAYISI kiyaslaniyordu; hangi satirin menzil disinda
// kaldigi (kimlik) artik aranmiyordu. Yeni not alti ada kadar "ikon / tur" adlarini yazar: adlar ayristirilip eski motorun
// satir basina notlarindaki adlarla kume olarak karsilastirilir. Altidan fazla satirda yazilan adlar eski adlarin alt
// kumesi olmali; sayi kiyasi (stripRange) ayrica surer.
// Donen: { names: [siralanmis adlar], total: anlatilan satir sayisi, complete: butun adlar yazildi mi }
export function rangeLines(notes) {
  const names = [];
  let total = 0;
  let complete = true;
  for (const n of notes.filter(rangeNote)) {
    const old = /^Menzil dışı kaldı: (.+) \([\d,.]+ km\) hiç ateş edemedi\.$/.exec(n.tr);
    if (old) { names.push(old[1]); total += 1; continue; }
    const many = /^Menzil dışı kaldı: .+ birliklerinden (\d+) satır hiç ateş edemedi \((.*?)\)\. /.exec(n.tr);
    if (many) {
      const listed = [...many[2].matchAll(/(?:^|, )(.+?) \(menzil [^)]*\)/g)].map((m) => m[1]);
      names.push(...listed);
      total += Number(many[1]);
      if (listed.length !== Number(many[1])) complete = false;
      continue;
    }
    const one = /^Menzil dışı kaldı: (.+?) \(menzil [^)]*\) hiç ateş edemedi\. /.exec(n.tr);
    if (one) { names.push(one[1]); total += 1; } else { complete = false; total += 1; }
  }
  return { names: names.sort(), total, complete };
}

// Yeni ve eski raporun menzil notlari ayni satirlari mi anlatiyor. assert: node:assert/strict
export function checkRangeNames(assert, nowNotes, oldNotes, label) {
  const now = rangeLines(nowNotes);
  const old = rangeLines(oldNotes);
  assert.equal(old.complete, true, `${label}: eski menzil notu ayristirildi`);
  if (now.complete) assert.deepEqual(now.names, old.names, `${label}: menzil disi kalan satirlarin adlari`);
  else {
    const pool = [...old.names];
    for (const name of now.names) {
      const at = pool.indexOf(name);
      assert.ok(at >= 0, `${label}: "${name}" eski motorda menzil disi degildi`);
      pool.splice(at, 1);
    }
  }
}

export function stripRange(report) {
  let lines = 0;
  report.notes = report.notes.filter((n) => {
    if (!rangeNote(n)) return true;
    const many = /(\d+) satır hiç ateş edemedi/.exec(n.tr);
    lines += many ? Number(many[1]) : 1;
    return false;
  });
  return lines;
}

// Analiz 14 Kasim 2026 S-10: arazi verisi yalniz bazi ciftlerde eksikse not kac ciftin duz sayildigini yazar (hepsi eksikse
// metin eskisiyle aynidir). Arazili karsilastirmada bu not iki listeden de cikar
export const flatNote = (n) => n.tr.startsWith('Arazi verisi alınamadı');

// Bulgu 4 ve 5: siper ve yukseklik notlari yalniz etkinin isledigi ikona ve yone yazilir. Arazili karsilastirmada bu iki not
// ailesi iki listeden de cikar, kalan notlar ayni sirada olmali
export const terrainNote = (n) => n.tr.startsWith('Siper: ') || n.tr.startsWith('Yükseklik');

// Sarsilma (SPEC-v8 2): yeni girdili raporda kirilan yanin catismaya girmis, satiri kalan ana birimine units[].withdrew yazilir
// (battle:apply ikonu sarsilmis yapar). Sayilari degistirmez; yalniz kirilan yanda ve satiri kalan birimde olabilir. Denetlenip
// silinir, bulunan sayi doner
export function stripWithdrew(report, label) {
  let n = 0;
  for (const s of report.sides) {
    for (const u of s.units) {
      if (!('withdrew' in u)) continue;
      assert.equal(u.withdrew, true, label);
      assert.ok(s.broken && !u.role && u.lines.some((l) => l.after > 0), `${label}: withdrew yalniz kirilan yanin kalan birimine`);
      delete u.withdrew;
      n += 1;
    }
  }
  return n;
}

// Kayip turleri (SPEC-v8 2. asama): yeni girdili raporda satirlara killed, wounded, captured, kirilan yana captor yazilir. Sayilari
// degistirmez (lost ayni kalir, yalniz bolunur). Kurallari denetlenip silinir: piyadede uc tur toplami kayba esit, arac/ucak/
// gemide yalniz captured ve onarilabilirle birlikte kaybi asmaz; esir ve captor yalniz kirilan yanda. Bulunan satir sayisi doner
// SPEC-v46 Y1: yitirilen aracin murettebati yalniz raporda yazan ek alandir (crew) ve toplami tablodan bellidir; yalniz murettebati esir
// dusen yanin captor alani da yenidir. Eski motorla karsilastirilan rapordan ikisi de dogrulanip cikar, kalan her bayt ayni olmali
function dropCrew(l, label) {
  if (!l.crew) return;
  assert.equal(Object.values(l.crew).reduce((n, x) => n + x, 0), (l.lost - (l.spent || 0) - (l.damaged || 0)) * crewOf(l.category), `${label}: murettebat`);
  delete l.crew;
}
export function noCrew(report) {
  const r = structuredClone(report);
  for (const s of r.sides) {
    const lines = s.units.flatMap((u) => u.lines);
    const infantry = lines.some((l) => l.captured && (unitCategory(l.category) || {}).targetClass === 'infantry');
    if (!infantry && lines.some((l) => l.crew && l.crew.captured)) delete s.captor;
    for (const l of lines) dropCrew(l, l.typeId);
  }
  for (const c of r.carrier || []) for (const e of c.embarked || []) delete e.crew;
  return r;
}

export function stripCasualties(report, label) {
  let n = 0;
  for (const s of report.sides) {
    if ('captor' in s) {
      assert.ok(s.broken && typeof s.captor === 'string' && s.captor, `${label}: captor yalniz kirilan yanda`);
      delete s.captor;
    }
    for (const u of s.units) {
      for (const l of u.lines) {
        dropCrew(l, label);
        const has = ['killed', 'wounded', 'captured'].filter((k) => k in l);
        if (!has.length) continue;
        for (const k of has) assert.ok(Number.isInteger(l[k]) && l[k] > 0, `${label}: ${k} pozitif tam sayi`);
        const cat = unitCategory(l.category);
        if (cat && cat.targetClass === 'infantry') {
          assert.equal((l.killed || 0) + (l.wounded || 0) + (l.captured || 0), l.lost, `${label}: piyade turleri kayba esit`);
        } else {
          assert.ok(!('killed' in l) && !('wounded' in l), `${label}: arac olu/yarali yazmaz`);
          assert.ok(l.captured + (l.damaged || 0) <= l.lost, `${label}: ele gecen + onarilabilir kaybi asmaz`);
        }
        if (l.captured) assert.ok(s.broken, `${label}: esir yalniz kirilan yanda`);
        delete l.killed;
        delete l.wounded;
        delete l.captured;
        n += 1;
      }
    }
  }
  return n;
}
