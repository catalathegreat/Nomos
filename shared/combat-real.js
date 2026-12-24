// Zorby Map: kurgusal Model BM kriz haritasi, zararsiz egitim yazilimi. SPEC-v46 savas kurallari, shared/combat.js'ten ayri dosya:
// simulateBattle'in bayt kodu V8 sinirina yaklasmasin (v22 duzeltme D-3). Saf hesap, sayilar oyun dengesidir.
//   spotShare (Y10): ucak ve denizaltiya gorulme zari atilmaz. Her hedefin bu adimda gorulen payi vardir (zarin beklenen degeri); ates o
//     pay kadar isler, gorulmeyene dusen ates yerdeki hedeflere kayar, baska hedef yoksa bosa gider. Kuvvet kac ikona, kac ture
//     bolunurse bolunsun sonuc ayni kalir.
//   realWar (O8, O9): piyadenin yakindan zirha etkisi, kademeli temas, taarruz ve savunma farki, hava savunmasinin kamikazeye kapasitesi,
//     catisma icinde cephane, uzaktan vurusa karsi ates, denizalti avi ve vurusu. Sivil kayip ve tesis hasari: civil.js, facility-damage.js
import {
  AMMO_USE, AMMO_LOW, ARMOR_RESIDUAL, ATTACK_SHOCK, CONTACT_OUT_OF_RANGE, EYE_DETECTION, KAMIKAZE_INTERCEPT, MAX_NAMES_IN_NOTE, PILOT_DETECTION,
  VISUAL_STEALTH, clamp, jammedDetection, pct,
} from './combat-tables.js';
import { ammoFactor, armorFactor, detectionChance } from './combat-factors.js';
import { COUNTER_CATEGORIES, COUNTER_KM } from './strike.js';

// --- Y10: gorulen pay ---
// Hedefin bu adimdaki gorulme paylari: net ag sensorunun gorme sansi (radar, SAM, gemi; netChance), own gozle goren satir -> payi, any kim gorurse gorsun,
// sensor bunun gozsuz kismi (not icin). Ayni isi yapan sensorlerin en iyisi sayilir: savunmayi ikonlara bolmek de sonucu degistirmez
export function spotOf({ stealth, net: seen, visual, night, eye }) {
  const own = new Map();
  let best = 0;
  for (const x of visual) {
    const p = detectionChance(stealth * VISUAL_STEALTH - ((x.role === 'pilot' ? PILOT_DETECTION : x.line.detection) - night));
    own.set(x.line, p);
    best = Math.max(best, p);
  }
  const sensor = 1 - (1 - seen) * (1 - best);
  return { net: seen, own, sensor, any: eye ? Math.max(sensor, detectionChance(stealth - (EYE_DETECTION - night))) : sensor };
}

// Atanin hedefi gordugu pay: duz atisli birlik ve denizdeki hedefe atan herkes ortak goruyu, hava savunmasi ve ucak agi ve kendi gozunu kullanir
export function shareSeen(shooter, target) {
  const { spot } = target;
  if (target.cls !== 'air' || shooter.fire === 'direct') return spot.any;
  const own = spot.own.get(shooter) || 0;
  return 1 - (1 - spot.net) * (1 - own);
}

// Gorulmeyen hedeflere dusen agirlik (hidden) acik hedeflere (open) dagitilir. weight: secilen hedeflerin agirligi
export function spillOver(weight, hiddenAt, picked, hidden, open) {
  if (!(hidden > 0) || !(open > 0)) return;
  const k = 1 + hidden / open;
  for (let i = 0; i < picked; i++) if (!hiddenAt[i]) weight[i] *= k;
}

// --- O8 ---
export const REAL_ATTACK_SHOCK = 0.3; // taarruz atilimi (ATTACK_SHOCK yerine)
export const STANDOFF_LINE_FIRE = 0.5; // iki yan da savunmadaysa kimse yaklasmaz: duz atis yarisi
// Bir elemanin adimda dusurebildigi kamikaze IHA (KAMIKAZE_INTERCEPT yerine): batarya ve top ucuz IHA'ya karsi da ise yarar
export const REAL_INTERCEPT = Object.freeze({ ...KAMIKAZE_INTERCEPT, aa_gun: 2.7, sam: 2.2 });
// Piyade sinifinin yakindan zirha delmesi (el tipi tanksavar): acikta en az AT_OPEN, sehirde ve engebede AT_ROUGH; AT_FULL_KM'ye kadar tam,
// AT_MAX_KM'de kartin kendi delmesi
export const AT_OPEN = 12;
export const AT_ROUGH = 42;
export const AT_FULL_KM = 2;
export const AT_MAX_KM = 4;

// --- SPEC-v47 C3: puan bosa gitmesin (realWar) ---
// Karistirma: kesfi gizliligin altina dusen sensor eskiden 50 puanda butun butun kor oluyordu, ustu hicbir sey degistirmiyordu. Artik
// karistirilan sensor gordugunun bir kismini (JAM_LEAK) yine secer; pay puan arttikca azalan adimlarla iner, 100 puanda kalmaz
export const JAM_LEAK = 1.5;
export const jamLeak = (jam) => (1 - clamp(jam, 0, 100) / 100) ** JAM_LEAK;
// Ag sensorunun (radar, SAM, gemi) bu gizlilikteki hedefi gorme sansi; line.jam: uzerindeki karistirma puani
export function netChance(stealth, line, real) {
  if (!(line.jam > 0)) return detectionChance(stealth - line.detection);
  const chance = detectionChance(stealth - jammedDetection(line.detection, line.jam));
  return real ? Math.max(chance, detectionChance(stealth - line.detection) * jamLeak(line.jam)) : chance;
}
export const bestChance = (stealth, lines, real) => lines.reduce((m, l) => Math.max(m, netChance(stealth, l, real)), 0);

// Zirh: delen silaha karsi da kademeli. Eski kuralda zirh silahin delmesini gecene kadar yalniz ARMOR_RESIDUAL payini keserdi; artik delmenin
// ARMOR_BITE katindan sonra mermilerin bir kismi da islemez, pay azalan adimlarla buyur. Altinda ve cok ustunde sonuc eski kuralla ayni
export const ARMOR_BITE = 0.6;
const ARMOR_BITE_MAX = 0.64;
export function realArmorFactor(pen, armor) {
  const a = clamp(armor, 0, 100);
  if (!(a > pen * ARMOR_BITE)) return armorFactor(pen, a);
  const through = 1 - ARMOR_BITE_MAX * (1 - Math.exp(ARMOR_BITE - a / pen));
  return Math.min(through, pen >= a ? 1 : (pen / a) ** 2) * (1 - (ARMOR_RESIDUAL * a) / 100);
}
export const armorRule = (real) => (real ? realArmorFactor : armorFactor);

// --- SPEC-v47 C4: kamikaze dalgasi ---
// Bu adimda kalkan muhimmat (plan.wave, tam sayi). plan: { k, want: kalan muhimmatin bu adima dusen payi }. Eski kuralda her ikonun payi
// yukari yuvarlanirdi: ayni sayi ona bolununce daha cogu birden kalkar, savunma daha cabuk doyardi. realWar'da yuvarlama yan basina birdir,
// artan muhimmat payi en cok kesilen ikonlardan baslayarak dagitilir. Yerde vurulan muhimmatin kesri de yan basina sayilir: 0,9'u kalan on ikon
// dokuz muhimmat yollar, eksigi otekilerin kesrinden duser (plan.take: ikonun sayisindan dusecek pay). Tek ikonda iki kural aynidir
export function launchWaves(plans, real) {
  if (!real) {
    for (const p of plans) p.take = p.wave = Math.min(Math.floor(p.k.count + 1e-9), Math.ceil(p.want - 1e-9));
    return;
  }
  const sum = (list, f) => list.reduce((n, p) => n + f(p), 0);
  for (const side of new Set(plans.map((p) => p.k.side))) {
    const list = plans.filter((p) => p.k.side === side);
    const have = sum(list, (p) => p.k.count);
    let rest = Math.min(Math.floor(have + 1e-9), Math.ceil(sum(list, (p) => p.want) - 1e-9));
    for (const p of list) {
      p.wave = Math.min(Math.floor(p.k.count + 1e-9), Math.floor(p.want + 1e-9));
      rest -= p.wave;
    }
    const cut = (p) => p.want - p.wave;
    for (const p of [...list].sort((a, b) => cut(b) - cut(a) || b.k.count - a.k.count)) {
      if (rest <= 0) break;
      if (p.wave >= Math.ceil(p.k.count - 1e-9)) continue;
      p.wave += 1;
      rest -= 1;
    }
    for (const p of list) p.take = Math.min(p.wave, p.k.count);
    const owed = sum(list, (p) => p.wave - p.take);
    const spare = have - sum(list, (p) => p.take);
    if (owed > 0 && spare > 0) for (const p of list) p.take += (p.k.count - p.take) * Math.min(1, owed / spare);
  }
}

// Raporun kamikaze satirlari: beklenen degerler (kesirli) tam sayiya iner, dusen + karistirilan + isabet = gonderilen (en buyuk kalan yontemi).
// Verdirilen kayip adimin atesindeki payindan gelir, yaklasiktir. carry (realWar): yuvarlama artigi yanin sonraki satirina gecer; yirmi ikonun
// yarimsar dusurulen muhimmati "hic dusmedi" diye yazilmaz
export function kamiSplit(k, carry = null) {
  const own = [k.kami.downed, k.kami.jammed, k.kami.hit];
  const parts = carry ? own.map((v, i) => Math.max(0, v + carry[i])) : own;
  const out = parts.map((v) => Math.floor(v + 1e-9));
  let rest = k.kami.sent - out.reduce((n, v) => n + v, 0);
  const order = parts.map((v, i) => [v - out[i], i]).sort((x, y) => y[0] - x[0] || x[1] - y[1]);
  for (const [, i] of order) {
    if (rest <= 0) break;
    out[i] += 1;
    rest -= 1;
  }
  for (let i = 2; carry && rest < 0 && i >= 0; i--) { const n = Math.min(out[i], -rest); out[i] -= n; rest += n; }
  if (carry) own.forEach((v, i) => { carry[i] += v - out[i]; });
  return { sent: k.kami.sent, downed: out[0], jammed: out[1], hit: out[2], inflicted: Math.round(k.kami.inflicted) };
}
export function kamiRowsOf(list, real) {
  const carry = new Map();
  return list.map((k) => {
    if (real && !carry.has(k.side)) carry.set(k.side, [0, 0, 0]);
    return { itemId: k.unit.itemId, typeId: k.typeId, name: k.name, side: k.side.key, ...kamiSplit(k, carry.get(k.side) || null) };
  });
}

// Kartin delmesiyle hesaplanan direncin kati (1: degismez). v: ikon ciftinin arazisi
export function closeAssault(pen, armor, v) {
  if (!(v.dist < AT_MAX_KM)) return 1;
  const rough = v.urbanS || v.urbanT ? 1 : Math.min(1, Math.max(v.ruggedS, v.ruggedT));
  const near = v.dist <= AT_FULL_KM ? 1 : (AT_MAX_KM - v.dist) / (AT_MAX_KM - AT_FULL_KM);
  const reach = AT_OPEN + (AT_ROUGH - AT_OPEN) * rough;
  return reach > pen ? realArmorFactor(pen + (reach - pen) * near, armor) / realArmorFactor(pen, armor) : 1;
}

// Menzil payi (CU-05): menzilin 0,8 katindan 1,2 katina dogrusal azalir, ikonu bir metre kaydirmak sonucu sicratmaz
export function reachFactor(dist, range) {
  if (dist <= range * 0.8) return 1;
  return dist >= range * 1.2 ? CONTACT_OUT_OF_RANGE : 1 - ((1 - CONTACT_OUT_OF_RANGE) * (dist - range * 0.8)) / (range * 0.4);
}

// --- O9: catisma icinde cephane ---
// Adim basina en cok topcunun harcamasi kadar sayilir (ucak ve hava savunmasi adim arasinda ikmal alir): tam cephaneli birligin altı adimi
// degismez, uzun catismada ates kendiliginden soner
export const STEP_AMMO_MAX = AMMO_USE.indirect;
export const ammoInBattle = (u) => Math.max(0, u.ammo - u.ammoSpent);
export function tireUnit(u, lines, round) {
  const now = ammoInBattle(u);
  if (now >= AMMO_LOW) return;
  for (const l of lines) {
    if (!l.cat || l.grounded || !(l.fireBase > 0)) continue;
    const cut = ammoFactor(now, l.fire === 'carrier' ? 'air' : l.fire);
    const next = l.fireBase * cut;
    if (next < l.fireMod && !u.tiredAt) u.tiredAt = round;
    l.fireMod = next;
    if (cut === 0 && l.cls === 'air') { l.grounded = true; l.flyShare = 0; } // cephanesi biten ucak ussunde kalir
  }
}
export function tireNotes(notes, units) {
  const list = units.filter((u) => u.tiredAt);
  if (!list.length) return;
  const first = Math.min(...list.map((u) => u.tiredAt));
  const names = (more) => list.slice(0, MAX_NAMES_IN_NOTE).map((u) => u.title).join(', ') + (list.length > MAX_NAMES_IN_NOTE ? ` ${more(list.length - MAX_NAMES_IN_NOTE)}` : '');
  notes.add(
    'tired',
    `Cephane yetişmedi: ${names((n) => `ve ${n} diğer`)} ${first}. adımdan sonra gittikçe daha az ateş etti.`,
    `Ammunition ran short: ${names((n) => `and ${n} more`)} fired less and less from step ${first} on.`,
  );
}

// --- O9: uzaktan vurusa karsi ates ---
// Gozcusuz atesin (UNOBSERVED_FIRE) bu kati; vurani goren radar varsa tamami. Vuran ustun kalir ama karsiliksiz degildir: esit topcuda
// radarsiz cevap catismanin yarisi, radarli cevap catisma kadar kayip verdirir
export const COUNTER_FIRE = 0.5;
// Vurulan yanin cevap verebilecek satiri: hedef ikonda ya da COUNTER_KM icinde (plan ayni kurali kullanir, strike.js counters)
export const isCounterLine = (l, near) => !!l.cat && COUNTER_CATEGORIES.has(l.cat.key) && near(l.unit) <= COUNTER_KM;
export function counterNotes(notes, side, label) {
  const list = side.lines.filter((l) => l.countered);
  if (!list.length) return;
  const names = [...new Set(list.map((l) => l.unit.title))];
  const shown = (more) => names.slice(0, MAX_NAMES_IN_NOTE).join(', ') + (names.length > MAX_NAMES_IN_NOTE ? ` ${more(names.length - MAX_NAMES_IN_NOTE)}` : '');
  const half = !list.some((l) => l.counterSeen);
  notes.add(
    'counter',
    `Karşı ateş: ${shown((n) => `ve ${n} diğer`)} menzilindeki ${label} birliklerine cevap verdi${half ? '; vuranı gören radar olmadığı için yarı güçle' : ''}.`,
    `Counter-fire: ${shown((n) => `and ${n} more`)} answered the ${label} units within range${half ? '; at half strength, with no radar seeing the striker' : ''}.`,
  );
}

// --- O9: denizalti avi ---
// Helikopter, IHA ve denizalti SUB_HUNT_KM icindeki denizaltiyi arar (gemi sonari eskisi gibi kendi menzilinde)
export const SUB_HUNT_KM = 40;
const SUB_HUNTERS = new Set(['helicopter', 'drone', 'submarine']);
export const SUB_HUNT_DETECTION = 45;
export const SUB_HUNT_HELICOPTER = 2.5; // helikopterin denizaltiya etkisi: asil avcidir, kartin deniz onceligi (0,2) yuzey gemisi icindir
export const isSubHunter = (cat) => !!cat && SUB_HUNTERS.has(cat.key);
// Denizaltinin kiyidaki tesise ve yerlesime fuze atisi (kartin arac onceligi bunun altindaysa)
export const SUB_SHORE_PRIORITY = 0.5;

export const attackShock = (real) => (real ? REAL_ATTACK_SHOCK : ATTACK_SHOCK);

// Y10 notlari: zar yerine ortalama gorulen pay
export function spotNotes(notes, l, label) {
  if (!(l.flownRounds > 0) || l.cls !== 'air' || !(l.seenRounds > 0)) return;
  const n = pct(l.seenRounds / l.flownRounds);
  if (l.sensorRounds > 0) {
    notes.add(`seen:${l.unit.uid}:${l.typeId}`, `Hava savunması gördü: ${label.tr} uçuşlarının ortalama %${n} kadarı tespit edildi.`,
      `Air defense saw it: on average ${n}% of the ${label.en} sorties were detected.`);
  } else {
    notes.add(`eye:${l.unit.uid}:${l.typeId}`, `Gözle görüldü: ${label.tr} uçuşlarının ortalama %${n} kadarı yerden görüldü.`,
      `Spotted by eye: on average ${n}% of the ${label.en} sorties were seen from the ground.`);
  }
}
