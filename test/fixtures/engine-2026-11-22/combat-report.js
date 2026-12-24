// Zorby Map: kurgusal Model BM kriz haritasi. Savas motorunun rapor parcalari (shared/combat.js'ten tasindi, v19):
// sonuc kategorisi, saat ve hava notlari, canlandirma atislarinin kirpilmasi, rapordaki taraflar. Zararsiz kod.
import { REPLAY_POWER_STEPS, NIGHT_EFFECTS, pct } from './combat-tables.js';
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

export function factionsOf(side, factionNames, shown) {
  const out = new Map();
  for (const u of side.units) {
    if (!shown(u) || !u.factionId || out.has(u.factionId)) continue;
    out.set(u.factionId, { id: u.factionId, name: factionNames.get(u.factionId) || u.factionName || '' });
  }
  return [...out.values()];
}
