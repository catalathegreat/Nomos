// Zorby Map: kurgusal Model BM kriz haritasi. Savas motorunun rapor parcalari (shared/combat.js'ten tasindi, v19):
// sonuc kategorisi, saat ve hava notlari, canlandirma atislarinin kirpilmasi, rapordaki taraflar. Zararsiz kod.
import { REPLAY_POWER_STEPS, NIGHT_EFFECTS, POSTURE_EXPOSURE, pct } from './combat-tables.js';
import { normalizeConditions, weatherEffects } from './combat-factors.js';

// --- Sonuc kategorisi (SPEC-v8 2) ---
// Kriz Masasinin komiteye anlatacagi kategori. Saf: yalniz rapor alanlarindan (lossPct, broken, wiped, winner, satir kayiplari)
// turetilir, boylece outcome tasimayan eski rapor da ayni sonucu verir. L_w kazananin agirlikli kayip orani (lossPct)
export const OUTCOMES = ['none', 'mutual', 'decisive', 'costly', 'edge', 'stalemate', 'attrition', 'strike'];
export const OUTCOME_LABELS = Object.freeze({
  none: { tr: 'Temas sonuçsuz', en: 'No result' },
  mutual: { tr: 'Karşılıklı çöküş', en: 'Mutual collapse' },
  decisive: { tr: 'Kesin zafer', en: 'Decisive victory' },
  costly: { tr: 'Ağır bedelli zafer', en: 'Costly victory' },
  edge: { tr: 'Üstünlük, karar yok', en: 'Advantage, no decision' },
  stalemate: { tr: 'Çıkmaz', en: 'Stalemate' },
  attrition: { tr: 'Karşılıklı yıpranma', en: 'Mutual attrition' },
  strike: { tr: 'Uzaktan vuruş', en: 'Ranged strike' },
});
export const DECISIVE_LOSS = 0.25; // kazananin kaybi bunun altindaysa kesin zafer
export const STALEMATE_LOSS = 0.2; // iki yanin kaybi da bunun altindaysa cikmaz

export function outcomeOf(report) {
  if (!report || typeof report !== 'object' || !Array.isArray(report.sides) || report.sides.length !== 2) return null;
  if (report.mode === 'strike') return 'strike';
  const [a, b] = report.sides.map((s) => (s && typeof s === 'object' ? s : {}));
  const lostAny = [a, b].some((s) => (Array.isArray(s.units) ? s.units : []).some((u) => (u && Array.isArray(u.lines) ? u.lines : [])
    .some((l) => l && Number(l.lost) - (Number(l.spent) || 0) > 0))); // SPEC-v21: harcanan kamikaze kayip degil
  if (!lostAny) return 'none';
  const out = (s) => s.broken === true || s.wiped === true;
  const loss = (s) => (Number.isFinite(s.lossPct) ? s.lossPct : 0) / 100;
  if (out(a) && out(b)) return 'mutual';
  if (out(a) || out(b)) return loss(out(a) ? b : a) < DECISIVE_LOSS ? 'decisive' : 'costly';
  const winner = report.summary && report.summary.winner;
  if (winner && winner !== 'draw') return 'edge';
  return loss(a) < STALEMATE_LOSS && loss(b) < STALEMATE_LOSS ? 'stalemate' : 'attrition';
}

// Saat ve hava notlari (SPEC-v6 2). Yuzdeler sabitlerden: tablo degisirse metin de degisir
export function conditionNotes(raw, balance) {
  const c = normalizeConditions(raw);
  const out = [];
  const less = (v) => 100 - pct(v);
  if (c.time === 'night') {
    const n = NIGHT_EFFECTS;
    out.push({
      key: 'night',
      tr: `Gece: doğrudan ateş %${less(n.direct)} azaldı, gözle keşif (MANPADS, uçaksavar, pilot) gizliliğe karşı ${n.visual} puan kaybetti, uzaktan atışın isabeti %${less(n.standoff)} düştü.`,
      en: `Night: direct fire reduced by ${less(n.direct)}%, visual spotting (MANPADS, AA guns, pilots) lost ${n.visual} points against stealth, stand-off accuracy fell by ${less(n.standoff)}%.`,
    });
  }
  const w = weatherEffects(c.weather, balance);
  if (c.weather === 'rain') {
    out.push({
      key: 'weather',
      tr: `Yağmur: dolaylı ateş %${less(w.indirect)}, uçak ateşi %${less(w.air)} azaldı.`,
      en: `Rain: indirect fire reduced by ${less(w.indirect)}%, aircraft fire by ${less(w.air)}%.`,
    });
  } else if (c.weather === 'fog') {
    out.push({
      key: 'weather',
      tr: `Sis: görüş daraldı (görüş payı %${pct(w.sight)}), gözle keşif ${w.visual} puan kaybetti, uçak ateşi %${less(w.air)} azaldı.`,
      en: `Fog: visibility dropped (line of sight share ${pct(w.sight)}%), visual spotting lost ${w.visual} points, aircraft fire reduced by ${less(w.air)}%.`,
    });
  } else if (c.weather === 'storm' && pct(w.fly) < 100) {
    // Denge ayarinda firtina etkisiz ya da yok denecek kadar azsa (yuvarlanmis yuzde 100) not yazilmaz; yuvarlanmis
    // azalmasi 0 olan dolayli ates parcasi nottan cikar
    const indirect = less(w.indirect) > 0;
    out.push({
      key: 'weather',
      tr: indirect
        ? `Fırtına: uçakların yalnız %${pct(w.fly)} kadarı kalkabildi, uçak ateşi %${less(w.air)}, dolaylı ateş %${less(w.indirect)} azaldı.`
        : `Fırtına: uçakların yalnız %${pct(w.fly)} kadarı kalkabildi, uçak ateşi %${less(w.air)} azaldı.`,
      en: indirect
        ? `Storm: only ${pct(w.fly)}% of the aircraft could take off, aircraft fire reduced by ${less(w.air)}%, indirect fire by ${less(w.indirect)}%.`
        : `Storm: only ${pct(w.fly)}% of the aircraft could take off, aircraft fire reduced by ${less(w.air)}%.`,
    });
  }
  return out;
}

// Haritadaki efektin turu: birlik kategorisini ve sayiyi disari vermez
export function fxOf(shooter, target) {
  const key = shooter.cat.key;
  if (shooter.fire === 'air') return target.cls === 'air' ? 'intercept' : 'strike';
  if (target.cls === 'air') return key === 'aa_gun' || shooter.fire === 'direct' ? 'flak' : 'missile';
  if (shooter.fire === 'indirect') return key === 'rocket_artillery' || key === 'missile_ship' || key === 'submarine' ? 'rocket' : 'shell';
  if (key === 'atgm') return 'missile';
  return key === 'tank' || key === 'ifv' ? 'cannon' : 'tracer';
}

// Tur atislarini en gucluden kirpar, gucu 1-5 duzeyine indirir: gercek hasar animasyona cikmaz.
// dmg: atisin o turda hedefe gonderdigi ates (piyade esdegeri kayip, hedefin kalan gucuyle sinirli degil; gelistirme
// plani 16, yalniz sivil kayip tahmini okur). rest: tur basina atis sinirinda kirpilan atislarin hedef ve efekt basina
// dmg toplami (havadaki hedefe gidenler haric), sivil tahmin kirpilan atesi de sayar. pw: ayni atislarin guc duzeyi (1-5)
// toplami; varsayilan dengede sivil tahmin duzeyi sayar, boylece sivil kayip baska ikon ciftlerinin kirpmasina bagli kalmaz
// (gece denetimi bulgu 2). Uzaktan atan ucagin atisi kaynak ikonla ayri kayittir (from, far): isabetsizlik ona gore uygulanir.
// Animasyon (shared/battlefx.js) bu alanlari tasimaz; rapor delegeye hic gitmez (shared/visibility.js)
export const REPLAY_FULL_VALUE = REPLAY_POWER_STEPS[REPLAY_POWER_STEPS.length - 1]; // guc 5'in alt siniri
// withDmg: yalniz yeni girdili (extended) catismada yazilir; yeni girdi verilmeyen rapor eskisinin aynisi kalir
const dmgOf = (value) => Math.round(value * 100) / 100;
const powerOf = (value) => 1 + REPLAY_POWER_STEPS.filter((v) => value >= v).length;
export function replayRound(shots, limit, withDmg) {
  const sorted = [...shots.values()].sort((a, b) => b.value - a.value);
  const list = sorted.slice(0, limit);
  const rest = new Map();
  if (withDmg) {
    for (const x of sorted.slice(limit)) {
      if (x.air || !(x.value > 0)) continue;
      const key = x.far ? `${x.to}|${x.fx}|${x.from}` : `${x.to}|${x.fx}`;
      const r = rest.get(key) || (x.far ? { to: x.to, fx: x.fx, from: x.from, far: x.far, dmg: 0, pw: 0 } : { to: x.to, fx: x.fx, dmg: 0, pw: 0 });
      r.dmg += x.value;
      r.pw += powerOf(x.value);
      rest.set(key, r);
    }
  }
  return {
    shots: list.map(({ value, ...x }) => ({
      ...x,
      power: powerOf(value),
      ...(withDmg && value > 0 ? { dmg: dmgOf(value) } : {}),
    })),
    ...(rest.size ? { rest: [...rest.values()].map((r) => ({ ...r, dmg: dmgOf(r.dmg) })) } : {}),
  };
}

// SPEC-v36 4: uzaktan vurusun hedefi birliksiz tesis olunca sunucu motor girdisine sentetik bir "yapi" satiri koyar (tur kimligi
// STRUCTURE_TYPE_ID, satirda structure: true). Raporu okuyan her yer (kalan sayilar, onarim, yarali, esir, bilanco, rapor penceresi)
// bu satiri birlik saymaz: tek yardimci budur
export const STRUCTURE_TYPE_ID = '__structure';
export const isStructureLine = (line) => !!line && typeof line === 'object' && line.structure === true;

export function factionsOf(side, factionNames, shown) {
  const out = new Map();
  for (const u of side.units) {
    if (!shown(u) || !u.factionId || out.has(u.factionId)) continue;
    out.set(u.factionId, { id: u.factionId, name: factionNames.get(u.factionId) || u.factionName || '' });
  }
  return [...out.values()];
}

// --- Neden boyle bitti (SPEC-v46 SA-17, denge realWar 1 iken) ---
// Raporun basindaki en cok REASONS_MAX cumle: ise yaramayan silah, eriyen sinif, cevapsiz kalan ucak, belirleyici birlik, sayi ustunlugu,
// savunanin avantaji. winner: kazanan yanin anahtari ya da 'draw'. Cumleler motorun kendi sayilarindan; ledger adim adim kayip kaydidir (satir, o ana dek kayip, en cok vuran satir)
export const REASONS_MAX = 3;
const CLASS_NAMES = { infantry: ['piyade', 'infantry'], vehicle: ['kara aracı', 'ground vehicles'], air: ['uçak', 'aircraft'], sea: ['gemi', 'ships'] };
const num = (n, en) => Math.round(n).toLocaleString(en ? 'en-GB' : 'tr-TR');
export function battleReasons(sides, labels, ledger, winner) {
  const won = sides.findIndex((s) => s.key === winner);
  const lines = sides.map((s) => s.lines.filter((l) => l.cat && l.engaged && !l.wing && !l.kamikaze && l.before > 0));
  const mass = (list, left = false) => list.reduce((n, l) => n + (left ? l.after : l.before) * l.hp, 0);
  const all = lines.map((x) => mass(x));
  const lossOf = (list) => (list.length ? 1 - mass(list, true) / mass(list) : 0);
  // Verdirilen kayip (can agirlikli), adimin en cok vuran satirina yazilir
  const dealt = new Map();
  const was = new Map();
  for (const { hits } of ledger) {
    for (const h of hits) {
      const lost = h.upTo - (was.get(h.line) || 0);
      was.set(h.line, h.upTo);
      if (h.top && lost > 0) dealt.set(h.top, (dealt.get(h.top) || 0) + lost * h.line.hp);
    }
  }
  const out = [];
  const add = (key, tr, en) => out.push({ key, tr, en });
  sides.forEach((s, i) => {
    const foe = 1 - i;
    const mine = lines[i];
    const theirs = lines[foe];
    const armor = theirs.filter((l) => l.cls === 'vehicle' && l.armor >= 30);
    const rifles = mine.filter((l) => l.cls === 'infantry' && l.fire === 'direct' && l.pen < 50);
    const antitank = mine.filter((l) => l.pen >= 50 && l.pri.vehicle > 0 && l.fired);
    if (mass(rifles) > all[i] * 0.5 && mass(armor) > all[foe] * 0.3 && lossOf(armor) < 0.1 && mass(antitank) < all[i] * 0.1) {
      add(`armor:${s.key}`, `${labels[i]} piyadesi ${labels[foe]} zırhına işleyemedi: ${num(armor.reduce((n, l) => n + l.before, 0))} zırhlının kaybı %${pct(lossOf(armor))}. Tanksavar, topçu ya da hava desteği gerekirdi.`,
        `${labels[i]} infantry could not hurt the armour of ${labels[foe]}: ${num(armor.reduce((n, l) => n + l.before, 0), true)} armoured vehicles lost ${pct(lossOf(armor))}%. It needed anti-tank weapons, artillery or air support.`);
    }
    // Yaninin ana sinifi eridi ama yan kirilmadi: "karar yok" sonucunun aciklamasi
    if (!s.broken) {
      for (const cls of Object.keys(CLASS_NAMES)) {
        const part = mine.filter((l) => l.cls === cls);
        const rest = mine.filter((l) => l.cls !== cls && l.after > 0);
        if (!rest.length || mass(part) < all[i] * 0.25 || lossOf(part) < 0.85) continue;
        const name = [...rest].sort((a, b) => b.after * b.hp - a.after * a.hp)[0];
        const none = part.every((l) => !(l.after > 0)); // tabloda sayi kaldiysa "tamamını" denmez
        const lost = pct(lossOf(part));
        add(`gone:${s.key}`, `${labels[i]} ${CLASS_NAMES[cls][0]} gücünün ${none ? 'tamamını' : lost >= 100 ? 'neredeyse tamamını' : `%${lost} kadarını`} yitirdi; ayakta kalan başlıca birlik ${num(name.after)} ${name.name}.`,
          `${labels[i]} lost ${none ? 'all' : lost >= 100 ? 'almost all' : `${lost}%`} of its ${CLASS_NAMES[cls][1]}; the main force left standing is ${num(name.after, true)} ${name.name}.`);
      }
    }
    const planes = [...theirs, ...sides[foe].lines.filter((l) => l.wing)].filter((l) => l.cls === 'air' && l.fired);
    const flak = mine.filter((l) => l.fired && l.cls !== 'infantry' && (l.fire === 'aa' || l.fire === 'air' || l.cls === 'sea') && l.pri.air > 0);
    const bombed = planes.reduce((n, l) => n + (dealt.get(l) || 0), 0);
    if (planes.length && !flak.length && bombed > all[i] * 0.08) {
      add(`sky:${s.key}`, `${labels[i]} hava savunması olmadan savaştı: ${labels[foe]} uçakları karşılıksız vurdu.`,
        `${labels[i]} fought without air defense: the aircraft of ${labels[foe]} struck unanswered.`);
    }
  });
  // Belirleyici birlik: kazanan yanin, yoksa daha az kayip verenin en etkili turu. Gemideki hava grubu gemi basina tek tur sayilir (SPEC-v49 S-6)
  const given = sides.map((s) => s.lines.reduce((n, l) => n + (dealt.get(l) || 0), 0));
  const ahead = won >= 0 ? won : lossOf(lines[0]) === lossOf(lines[1]) ? (given[0] >= given[1] ? 0 : 1) : lossOf(lines[0]) < lossOf(lines[1]) ? 0 : 1;
  const byType = new Map();
  for (const l of sides[ahead].lines) {
    if (!dealt.has(l)) continue;
    const key = l.wing ? `${l.ship.name} hava grubu` : l.name;
    const row = byType.get(key) || { tr: l.name, en: l.nameEn || l.name, sum: 0, wing: l.wing };
    if (l.wing && row.tr !== l.name) Object.assign(row, { tr: key, en: `${l.ship.name} air wing` });
    row.sum += dealt.get(l);
    byType.set(key, row);
  }
  const [best] = [...byType.values()].sort((a, b) => b.sum - a.sum);
  const share = best && given[ahead] > 0 ? best.sum / given[ahead] : 0;
  if (best && (byType.size > 1 || best.wing) && share >= 0.4) {
    add(`key:${sides[ahead].key}`, `${labels[ahead]} tarafında belirleyici olan ${best.tr}: verdirilen kaybın yaklaşık %${pct(share)} kadarı.`,
      `The decisive unit for ${labels[ahead]} was ${best.en}: about ${pct(share)}% of the losses it inflicted.`);
  }
  let top = null;
  for (const cls of Object.keys(CLASS_NAMES)) {
    const [a, b] = lines.map((x) => x.filter((l) => l.cls === cls).reduce((n, l) => n + l.before, 0));
    const weight = (mass(lines[0].filter((l) => l.cls === cls)) + mass(lines[1].filter((l) => l.cls === cls))) / (all[0] + all[1] || 1);
    const ratio = Math.max(a, b) / Math.max(1, Math.min(a, b));
    if (Math.min(a, b) > 0 && ratio >= 1.5 && weight >= 0.25 && (!top || weight > top.weight)) top = { cls, a, b, weight, ratio };
  }
  // Ustunluk kazananda degilse neden degildir: "yetmedi" diye yazilir, tek basina hic yazilmaz (SPEC-v49 S-6)
  const more = top ? (top.a > top.b ? 0 : 1) : -1;
  if (top && (more === won || out.length)) {
    const i = more;
    const [endTr, endEn] = more === won ? ['', ''] : [', bu yetmedi', ', which was not enough'];
    const k = top.ratio >= 10 ? Math.round(top.ratio) : Math.round(top.ratio * 10) / 10;
    add(`count:${sides[i].key}`, `${labels[i]} ${CLASS_NAMES[top.cls][0]} sayısında ${String(k).replace('.', ',')} kat üstündü: ${num(Math.max(top.a, top.b))} karşısında ${num(Math.min(top.a, top.b))}${endTr}.`,
      `${labels[i]} had ${k} times as many ${CLASS_NAMES[top.cls][1]}: ${num(Math.max(top.a, top.b), true)} against ${num(Math.min(top.a, top.b), true)}${endEn}.`);
  }
  // Taarruza karsi mevzi ve tahkimat
  sides.forEach((s, i) => {
    const attacker = sides[1 - i];
    if (attacker.posture !== 'attack' || s.posture === 'attack' || !s.postureHit || lossOf(lines[i]) >= lossOf(lines[1 - i])) return;
    const fort = s.units.some((u) => u.fortHit);
    const cut = 1 - (POSTURE_EXPOSURE[s.posture] / POSTURE_EXPOSURE.attack) * (fort ? 1 - Math.max(...s.units.map((u) => (u.fortHit ? u.fortCut : 0))) : 1);
    add(`hold:${s.key}`, `${labels[i]} ${fort ? 'tahkimatlı mevzide' : 'savunmada'} bekledi: gelen ateşten taarruz edene göre %${pct(cut)} daha az etkilendi.`,
      `${labels[i]} waited ${fort ? 'in fortified positions' : 'on the defensive'}: incoming fire hurt it ${pct(cut)}% less than the attacker.`);
  });
  return out.slice(0, REASONS_MAX);
}
