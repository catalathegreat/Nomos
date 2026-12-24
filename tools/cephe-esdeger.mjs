// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v26 4.6 esdegerlik denetleyicisi. Birlik sayilari ve
// catisma soyut oyun puanidir. Eski kod (varsayilan 007d4fc, git archive ile gecici klasore) ve bu agacin kodu ayni rastgele
// senaryolarda yan yana kosar; her senaryoda sunucunun sakladigi rapor (battle:simulate, applyOp sonrasi r.data.battle) ve
// arazi verisi bayt bayt karsilastirilir. Sunucu acmaz, ag kullanmaz (dosemeler tools/cephe-hiz.mjs'in sahte fetch'i ya da
// "ag yok"), diske yalniz gecici klasore yazar.
//
//   node tools/cephe-esdeger.mjs [--sayi 2000] [--tohum 1] [--eski <007d4fc kopyasinin koku>] [--ref 007d4fc] [--json]
//                                [--fark <klasor>] [--bas <n>] [--eski-once] [--boy <boy>]
// --fark: farkli senaryonun iki raporu oraya; --bas: ilk n senaryo atlanir; --eski-once: her senaryoda once eski agac kosar;
// --boy kucuk|orta|buyuk: yalniz o boydaki senaryolar (ayni tohumla ayni senaryolar)
//
// Senaryo havuzu (tohumdan belirlenimci): boy kucuk (1-8), orta (10-40), buyuk (60 x 60 ya da 120 x 120, bolmeyle 0,3-3 km
// halka, fronts); temasli (yakin) ya da temassiz (uzak); ilerlemeli ya da ilerlemesiz; yer ova, sehir, kiyi ve deniz (sahte
// yukseklikte 44. boylamin dogusu 0 alti: ulke poligonu sorgusu calisir), yuksek enlem, 180. meridyen; arazi sahte ya da ag yok.
// Motor (shared/combat.js) iki agacta aynidir; ayni girdide motor bir kez kosar, rapor kopyasi oteki agaca verilir (girdi
// farkliysa iki kez kosar ve fark rapora yansir). Raporda createdAt zaman damgasidir, karsilastirmadan once silinir.
//
// SPEC-v27 2.6 (kiyi cephesi ve ulke sorgusu): --kip v27 | sira, taban varsayilan 2a8b957.
//   node tools/cephe-esdeger.mjs --kip v27 [--sayi 2400] [--tohum 27] [--eski <2a8b957 kopyasi>] [--bas <n>] [--json] [--fark <klasor>]
//   node tools/cephe-esdeger.mjs --kip sira [--eski <2a8b957 kopyasi>]
//   node tools/cephe-esdeger.mjs --kip v27 --genis [--arazi sahte,alcak,404,kapali] ... (SPEC-v27 2.9: yalniz genis kume senaryolari,
//   senaryo27Genis; --arazi verilirse oteki arazi kiplerindeki senaryolar atlanir, ayni tohumla ayni senaryolar). --genis-sart: yeni
//   kodda genis kume olmayan (pairMany'nin 1000'den cok yakin cifti kabul ettigi ya da yakin ciftin az oldugu) senaryoda taban
//   kosmaz (atlanan sayilir); --yalniz-a: (B) kosmaz (yalniz onbelleksiz tabanla)
// Tabanin kopyasi git archive ile acilir ve server/terrain.js'in insideCountry'si yamalanir (tabanYamala): davranis ayni, yalniz
// disaridan acilip kapanabilen anahtarlar eklenir (createTerrain(...).__kiyi). v27 kipinde her senaryo uc kez kosar:
//   (A) yeni kod ile "tabanin landMemo'su kapali kopyasi" (her sorgu butun parcalarla, tam sorgu; ayni tam noktanin cevabi
//       tekrar hesaplanmaz, bu da tam sorgudur): rapor (applyOp sonrasi, createdAt haric), arazi verisi ve oturum (applyOp
//       sonrasi butun JSON, saat iki agacta ayni sabit) bayt bayt ayni olmali.
//   (B) yeni kod ile taban oldugu gibi (onbellek acik, ornekler senaryolar boyunca yasar: onbellek gecmisi birikir). Tabanin
//       onbellegi bir noktaya cevap verdiginde o noktanin tam cevabi da hesaplanir (yeni kodun countryLookup'i; A bunun tam
//       sorguyla ayni oldugunu ayrica gosterir); farkliysa kayda gecer (cagri sirasi, nokta, onbellek cevabi, tam cevap, hucre).
//       Rapor farkli cikan her senaryo tabanin onbelleksiz kopyasinda yeniden oynatilir: kayittaki cagrilara onbellegin
//       cevabi, otekilere tam cevap verilir. Yeniden oynatmanin raporu, arazisi ve oturumu tabaninkiyle bayt bayt ayniysa fark
//       yalniz o noktalarin onbellek cevabindan gelir. Aciklanmayan fark: kayit bossa ya da yeniden oynatma tutmazsa.
// Arazi kipleri: sahte (tools/cephe-hiz.mjs sahte yukseklik), alcak (alcak kiyi yuksekligi: su karari ulke poligonuna kalir),
// 404 (sahte, dosemelerin yaklasik yuzde 2,5'i 404), kirik (alcak, yuzde 2,5 404 ve yuzde 1 ag hatasi), kapali (ag yok). Ag hatasi
// arazi ornegini 30 sn cevrimdisi yapar (OFFLINE_RETRY_MS, saat donuk): kirik kipinde her senaryo taze orneklerle kosar.
// sira kipi: ayni surecte catisma sirasi (A; B sonra A; buyuk, B sonra A; A sonra B) yeni kodda raporu degistirmez, tabanda
// degistirebilir.
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sahteFetch, agYok } from './cephe-hiz.mjs';

const KOK = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Eski agac: git archive <ref> server shared public/data -> gecici klasor
export function eskiKur(ref = '007d4fc', hedef = null) {
  const dir = hedef || fs.mkdtempSync(path.join(os.tmpdir(), 'zorby-esdeger-'));
  const tar = path.join(dir, 'eski.tar');
  const g = spawnSync('git', ['-C', KOK, 'archive', '--format=tar', '-o', tar, ref, 'server', 'shared', 'public/data'], { encoding: 'utf8' });
  if (g.status !== 0) throw new Error(`git archive basarisiz: ${g.stderr}`);
  const t = spawnSync('tar', ['-xf', 'eski.tar'], { cwd: dir, encoding: 'utf8' }); // goreli yol: GNU tar "C:" onekini uzak makine sanmasin
  if (t.status !== 0) throw new Error(`tar basarisiz: ${t.stderr}`);
  fs.rmSync(tar, { force: true });
  return dir;
}

async function agac(kok) {
  const imp = (p) => import(pathToFileURL(path.join(kok, p)).href);
  const [ops, terrain, bt, war, combat, civil, rt, split] = await Promise.all([
    imp('server/ops.js'), imp('server/terrain.js'), imp('server/battle-terrain.js'), imp('server/war-runner.js'),
    imp('shared/combat.js'), imp('shared/civil.js'), imp('server/realtime.js'), imp('shared/units-split.js'),
  ]);
  const places = rt.parsePlaces(JSON.parse(fs.readFileSync(path.join(kok, 'public', 'data', 'places.json'), 'utf8')));
  return { kok, ops, terrain, bt, war, combat, civil, places, split };
}

const TURLER = {
  kara: [{ category: 'infantry' }, { category: 'tank' }, { category: 'artillery', rangeKm: 40 }, { category: 'atgm' }, { category: 'rocket_artillery', rangeKm: 90 }, { category: 'tank', rangeKm: 4 }],
  hava: [{ category: 'fighter' }, { category: 'bomber' }, { category: 'sam', rangeKm: 60 }, { category: 'aa_gun', targets: { infantry: 0.4, vehicle: 0.2, air: 1, sea: 0 }, rangeKm: 18 }, { category: 'infantry' }, { category: 'radar' }],
  deniz: [{ category: 'warship' }, { category: 'missile_ship' }, { category: 'infantry' }, { category: 'carrier' }, { category: 'fighter' }],
};
// [ad, enlem, boylam]: ova, sehir (gercek yerlesim listesi), kiyi ve deniz (44. boylamin dogusu sahte yukseklikte 0 alti)
const YERLER = [
  ['ova', 39.0, 35.0], ['sehir', 41.02, 28.95], ['sehir-dogu', 35.7, 51.4], ['kiyi', 40.0, 49.45], ['deniz', 42.0, 50.8],
  ['yuksek-enlem', 69.0, 33.0], ['meridyen', 0.1, 179.9], ['ada', 64.1, -21.9],
];

// Belirlenimci senaryo tanimi (oturum kurulmadan)
export function senaryo(r, i) {
  const boyR = r();
  const boy = boyR < 0.58 ? 'kucuk' : boyR < 0.96 ? 'orta' : 'buyuk';
  const [yer, enlem, boylam] = YERLER[Math.floor(r() * YERLER.length)];
  const tema = ['kara', 'kara', 'hava', 'deniz'][Math.floor(r() * 4)];
  const temas = r() < 0.65;
  const ilerleme = r() < 0.4;
  const arazi = r() < 0.75 ? 'sahte' : 'kapali';
  const nA = boy === 'kucuk' ? 1 + Math.floor(r() * 8) : boy === 'orta' ? 10 + Math.floor(r() * 31) : (r() < 0.5 ? 60 : 120);
  const nB = boy === 'buyuk' ? nA : boy === 'kucuk' ? 1 + Math.floor(r() * 8) : 10 + Math.floor(r() * 31);
  const aralik = temas ? 0.04 + r() * 0.2 : 0.5 + r() * 1.5;
  const yayilim = boy === 'buyuk' ? 0.3 + r() * 2.7 : 0.02 + r() * 0.2;
  return { no: i, boy, yer, enlem, boylam, tema, temas, ilerleme, arazi, nA, nB, aralik, yayilim, seed: 1 + Math.floor(r() * 1e9), r2: Math.floor(r() * 2 ** 31) };
}

// Oturumu yeni agacin op'lariyla kurar (oturum duz veri; eski agaca kopyasi gider)
export function kur(T, sc) {
  const r = rng(sc.r2);
  const admin = T.ops.makeProfile({ username: 'masa', role: 'admin', passHash: 'x' });
  const s = T.ops.newSessionData({ name: `Esdeger ${sc.no}`, admin });
  const run = (kind, payload = {}) => T.ops.applyOp(s, admin, { kind, ...payload }).data;
  const layer = run('layer:create', { layer: { name: 'Açık', visibility: { mode: 'public' } } }).layer;
  const fa = run('faction:create', { faction: { name: 'Kuzey', color: '#2563eb' } }).faction;
  const fb = run('faction:create', { faction: { name: 'Güney', color: '#c2410c' } }).faction;
  run('faction:relation', { a: fa.id, b: fb.id, relation: 'hostile' });
  if (sc.tema === 'deniz' && r() < 0.5) s.balance = { ...s.balance, seaBlocks: 1 };
  if (r() < 0.2) s.settings = { ...s.settings, conditions: { time: r() < 0.5 ? 'night' : 'day', weather: r() < 0.5 ? 'fog' : 'clear' } };
  // sc.menzil (yalniz --genis): dogrudan ates eden turlerin menzili (yakin cift cok olsun); verilmezse turler eskisi gibi
  const turler = sc.menzil ? TURLER[sc.tema].map((x) => (['infantry', 'tank', 'atgm'].includes(x.category) ? { ...x, rangeKm: sc.menzil } : x)) : TURLER[sc.tema];
  const tys = turler.map((x, i) => run('unitType:create', { unitType: { name: `Tür ${i + 1}`, ...x } }).unitType);
  const satirlar = (n) => Array.from({ length: 1 + Math.floor(r() * Math.min(n, 4)) }, () => ({ typeId: tys[Math.floor(r() * tys.length)].id, count: 1 + Math.floor(r() * 300) }))
    .filter((x, k, all) => all.findIndex((y) => y.typeId === x.typeId) === k);
  const op = { kind: 'battle:simulate', rounds: 2 + Math.floor(r() * 5), seed: sc.seed, ...(sc.ilerleme ? { advance: true } : {}) };
  if (sc.boy === 'buyuk') {
    const ordu = (f, ad, lng) => {
      const it = run('item:create', { item: {
        type: 'marker', layerId: layer.id, title: ad, factionId: f.id, geometry: { type: 'Point', coordinates: [lng, sc.enlem] },
        forces: tys.map((t) => ({ typeId: t.id, count: 200 + Math.floor(r() * 2000) })),
      } }).item;
      const cur = s.items.find((x) => x.id === it.id);
      run('unit:split', {
        id: it.id, rest: 'main', keep: 'command', spreadKm: Math.round(sc.yayilim * 100) / 100, rows: [{ count: sc.nA, pattern: '{ad} {n}', mode: 'equal' }],
        command: { level: 'army' }, expect: T.split.unitStamp(cur, s.layers.find((l) => l.id === cur.layerId)),
      });
      return it.id;
    };
    const a = ordu(fa, 'Kuzey Ordusu', sc.boylam);
    const b = ordu(fb, 'Güney Ordusu', sc.boylam + sc.aralik);
    const yan = (cmd) => s.items.filter((x) => x.commandId === cmd).map((x) => x.id);
    Object.assign(op, { sideA: yan(a), sideB: yan(b), fronts: { a, b } });
  } else {
    const mk = (f, k, B) => run('item:create', { item: {
      type: 'marker', layerId: layer.id, title: `${B ? 'B' : 'A'}${k}`, factionId: f.id,
      geometry: { type: 'Point', coordinates: [sc.boylam + (B ? sc.aralik : 0) + (r() - 0.5) * sc.yayilim, sc.enlem + (r() - 0.5) * sc.yayilim] },
      forces: satirlar(tys.length),
    } }).item.id;
    Object.assign(op, { sideA: Array.from({ length: sc.nA }, (_, k) => mk(fa, k, false)), sideB: Array.from({ length: sc.nB }, (_, k) => mk(fb, k, true)) });
  }
  return { s, admin, op };
}

const sirali = (o) => JSON.stringify(Object.keys(o || {}).sort().map((k) => [k, o[k]]));
const ozet = (v) => crypto.createHash('sha256').update(v).digest('hex').slice(0, 12);

// Tek agacta sunucu yolu: warRunner.prepare (motor ayni is parcaciginda), sonra applyOp. Donen { rapor, arazi } (JSON metni)
async function kos(T, terrain, { s, admin, op }, motor) {
  const engine = {
    simulateBattle: motor, pairTerrain: terrain.pairTerrain, pathWater: terrain.pathWater, landRoute: terrain.landRoute,
    farPair: terrain.farPair, pointTerrain: terrain.pointTerrain, worker: false,
    ...(typeof terrain.pairMany === 'function' ? { pairMany: terrain.pairMany } : {}),
  };
  const runner = T.war.createWarRunner();
  const ctx = {};
  const o = structuredClone(op);
  let arazi = '';
  let araziMs = 0;
  // Sure siniri (TERRAIN_WAIT_MS, 15 sn) karsilastirmada kaldirilir: eski kod buyuk catismada sinira takilip ciftlerin bir kismini
  // duz arazi sayabilir (makinenin hizina bagli sonuc). Mantik karsilastirilir; eski kodun sinira takilacagi senaryolar sayilir
  const tfb = async (sides, pairTerrain, _wait, helpers) => {
    const t0 = performance.now();
    const out = await T.bt.terrainForBattle(sides, pairTerrain, 600000, helpers);
    araziMs = performance.now() - t0;
    arazi = sirali(out);
    return out;
  };
  // Duvar saatine bagli butceler (yol denetimi ADVANCE_PATH_WAIT_MS, dolasma aramasi ROUTE_BUDGET_MS, cevrimdisi bekleme) iki
  // agacta makine yukune gore farkli yerde kesilebilir; degismeyen kodun bu belirsizligi karsilastirmaya girmesin diye prepare
  // boyunca Date.now dondurulur (butceler dolmaz, arama dugum butcesiyle belirlenimci biter)
  const saat = Date.now;
  const donuk = saat();
  Date.now = () => donuk;
  try {
    await runner.prepare({ s, sid: 'esdeger', op: o, ctx, war: engine, terrainForBattle: tfb });
  } finally {
    Date.now = saat;
  }
  ctx.civil = { civilianEstimate: T.civil.civilianEstimate, newsText: T.civil.newsText, places: T.places };
  let rapor;
  try {
    const res = T.ops.applyOp(s, s.profiles.find((p) => p.id === admin.id), o, ctx);
    const { createdAt, ...rest } = res.data.battle;
    rapor = JSON.stringify(rest);
  } catch (e) {
    rapor = `HATA ${e.message}`;
  }
  return { rapor, arazi, araziMs };
}

function argv(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}

export async function denetle({ sayi = 2000, tohum = 1, eski = null, ref = '007d4fc', yaz = () => {}, farkKlasoru = null, bas = 0, eskiOnce = false, boy = null } = {}) {
  const eskiKok = eski || eskiKur(ref);
  const Y = await agac(KOK);
  const E = await agac(eskiKok);
  const fetchSahte = sahteFetch();
  const arazi = {
    sahte: [Y.terrain.createTerrain({ fetchImpl: fetchSahte }), E.terrain.createTerrain({ fetchImpl: fetchSahte })],
    kapali: [Y.terrain.createTerrain({ fetchImpl: agYok }), E.terrain.createTerrain({ fetchImpl: agYok })],
  };
  const r = rng(tohum);
  const sonuc = { sayi: 0, ayni: 0, farkli: [], dagilim: {}, ciftler: 0, isciYolu: 0, sureMs: 0, eskiSinir: 0, enUzun: { yeni: 0, eski: 0 }, yavas: [] };
  const t0 = performance.now();
  for (let i = 0; i < sayi; i++) {
    const sc = senaryo(r, i);
    if (i < bas || (boy && sc.boy !== boy)) continue; // --bas: ilk senaryolar atlanir; --boy: yalniz o boy
    const kurulu = kur(Y, sc);
    const cache = new Map();
    const motor = (simulate) => (input) => {
      const key = Y.war.stableJson(input);
      if (!cache.has(key)) cache.set(key, simulate(input));
      return structuredClone(cache.get(key));
    };
    const [TY, TE] = arazi[sc.arazi];
    let coklu = 0;
    const many = TY.pairMany;
    const izle = { ...TY, pairMany: (list, o) => { const res = many(list, o); if (res) coklu += list.length; return res; } };
    const kosY = () => kos(Y, izle, { ...kurulu, s: structuredClone(kurulu.s) }, motor(Y.combat.simulateBattle));
    const kosE = () => kos(E, TE, { ...kurulu, s: structuredClone(kurulu.s) }, motor(E.combat.simulateBattle));
    let y;
    let e;
    if (eskiOnce) { e = await kosE(); y = await kosY(); } else { y = await kosY(); e = await kosE(); }
    sonuc.sayi += 1;
    const k = `${sc.boy}/${sc.temas ? 'temasli' : 'temassiz'}/${sc.ilerleme ? 'ilerlemeli' : 'ilerlemesiz'}/${sc.yer}/${sc.arazi}`;
    sonuc.dagilim[k] = (sonuc.dagilim[k] || 0) + 1;
    sonuc.ciftler += kurulu.op.sideA.length * kurulu.op.sideB.length;
    sonuc.isciYolu += coklu;
    if (e.araziMs > 15000) sonuc.eskiSinir += 1; // 007d4fc bu senaryoda 15 sn sinirina takilirdi
    if (y.araziMs > 5000 || e.araziMs > 5000) sonuc.yavas.push({ no: i, senaryo: k, yeniMs: Math.round(y.araziMs), eskiMs: Math.round(e.araziMs), isci: coklu });
    sonuc.enUzun = { yeni: Math.max(sonuc.enUzun.yeni, Math.round(y.araziMs)), eski: Math.max(sonuc.enUzun.eski, Math.round(e.araziMs)) };
    if (y.rapor === e.rapor && y.arazi === e.arazi) sonuc.ayni += 1;
    else {
      const fark = { no: i, senaryo: sc, rapor: [ozet(y.rapor), ozet(e.rapor)], arazi: [ozet(y.arazi), ozet(e.arazi)] };
      sonuc.farkli.push(fark);
      yaz(`FARK ${JSON.stringify(fark)}`);
      if (farkKlasoru) {
        fs.mkdirSync(farkKlasoru, { recursive: true });
        fs.writeFileSync(path.join(farkKlasoru, `fark-${i}.json`), JSON.stringify({ fark, yeni: y, eski: e }));
      }
    }
    if ((i + 1) % 50 === 0) yaz(`${i + 1}/${sayi} ayni ${sonuc.ayni} farkli ${sonuc.farkli.length} (${Math.round((performance.now() - t0) / 1000)} sn)`);
  }
  sonuc.sureMs = Math.round(performance.now() - t0);
  if (!eski) fs.rmSync(eskiKok, { recursive: true, force: true });
  return sonuc;
}

// ================================================================ SPEC-v27 2.6
// Tabanin server/terrain.js'ine ulke sorgusu anahtarlari (davranis ayni): kiyi.memo false iken her sorgu tam (onbellek okunmaz
// ve yazilmaz; kiyi.tamMemo verilirse ayni tam noktanin cevabi bir kez hesaplanir), kiyi.olay(no, p, cevap, anahtar) onbellek
// cevap verdiginde, kiyi.zorla (cagri no -> cevap) yeniden oynatmada, kiyi.tam (p -> cevap) onbelleksiz kipte tam sorgunun
// yerine (yeniden oynatma hizi icin). kiyi.sayac her ulke sorgusunda bir artar (senaryo basinda sifirlanir). kiyi.ilk (Map) verilirse
// onbellek hucresini dolduran ilk nokta saklanir (olay besinci argumani: cevabi verilen komsu nokta).
export function tabanYamala(kok) {
  const file = path.join(kok, 'server', 'terrain.js');
  let src = fs.readFileSync(file, 'utf8');
  const eski = `  function insideCountry(p) {
    if (countryParts === undefined) countryParts = loadCountries(countriesPath);
    if (!countryParts) return false;
    const key = \`\${p.lat.toFixed(3)},\${p.lng.toFixed(3)}\`;
    const known = landMemo.get(key);
    if (known !== undefined) return known;
    const x = ((((p.lng + 180) % 360) + 360) % 360) - 180;
    const y = p.lat;
    const hit = countryParts.some((c) => x >= c.w && x <= c.e && y >= c.s && y <= c.n && insidePart(c.rings, x, y));
    if (landMemo.size >= MAX_LAND_MEMO) landMemo.clear();
    landMemo.set(key, hit);
    return hit;
  }`;
  const yeni = `  const kiyi = { memo: true, tamMemo: null, olay: null, zorla: null, zorlaNokta: null, tam: null, sayac: 0, temizlendi: 0, ilk: null };
  const tamUlke = (p) => {
    const x = ((((p.lng + 180) % 360) + 360) % 360) - 180;
    const y = p.lat;
    return countryParts.some((c) => x >= c.w && x <= c.e && y >= c.s && y <= c.n && insidePart(c.rings, x, y));
  };
  function insideCountry(p) {
    if (countryParts === undefined) countryParts = loadCountries(countriesPath);
    if (!countryParts) return false;
    const no = kiyi.sayac++;
    if (kiyi.zorla && kiyi.zorla.has(no)) return kiyi.zorla.get(no);
    if (kiyi.zorlaNokta) {
      const z = kiyi.zorlaNokta.get(p.lat + ',' + p.lng);
      if (z !== undefined) return z;
    }
    if (!kiyi.memo) {
      if (kiyi.tam) return kiyi.tam(p);
      if (!kiyi.tamMemo) return tamUlke(p);
      const k = \`\${p.lat},\${p.lng}\`;
      let v = kiyi.tamMemo.get(k);
      if (v === undefined) {
        v = tamUlke(p);
        if (kiyi.tamMemo.size >= 2000000) kiyi.tamMemo.clear();
        kiyi.tamMemo.set(k, v);
      }
      return v;
    }
    const key = \`\${p.lat.toFixed(3)},\${p.lng.toFixed(3)}\`;
    const known = landMemo.get(key);
    if (known !== undefined) {
      if (kiyi.olay) kiyi.olay(no, p, known, key, kiyi.ilk ? kiyi.ilk.get(key) : null);
      return known;
    }
    const hit = tamUlke(p);
    if (landMemo.size >= MAX_LAND_MEMO) { landMemo.clear(); kiyi.temizlendi += 1; if (kiyi.ilk) kiyi.ilk.clear(); }
    landMemo.set(key, hit);
    if (kiyi.ilk) kiyi.ilk.set(key, [p.lat, p.lng]);
    return hit;
  }`;
  const ret = '  return { pairTerrain, pairMany, pointTerrain, farPair, pathWater, landRoute, forBattle, elevation, pruneCache, cacheStats };';
  if (src.split(eski).length !== 2 || src.split(ret).length !== 2) throw new Error('taban terrain.js beklenen bicimde degil (yama tutmadi)');
  src = src.replace(eski, yeni).replace(ret, ret.replace(' };', ', __kiyi: kiyi };'));
  fs.writeFileSync(file, src);
  return kok;
}

// Bozuk ag: dosemenin adresinden belirlenimci karar. kirik: yuzde 1 ag hatasi (fetch firlatir) ve yuzde 2,5 404; yalniz404
function adresKarari(url) {
  let h = 2166136261;
  for (let i = 0; i < url.length; i++) h = Math.imul(h ^ url.charCodeAt(i), 16777619) >>> 0;
  return h % 1000;
}
export function bozukFetch(ic, { hata = false } = {}) {
  return async (url, o) => {
    const k = adresKarari(String(url));
    if (hata && k < 10) throw new Error('ag hatasi (esdegerlik betigi)');
    if (k >= 10 && k < 35) return { status: 404, arrayBuffer: async () => new ArrayBuffer(0) };
    return ic(url, o);
  };
}

// [ad, enlem, boylam]. bogaz, fiyort, beyrut, ada: alcak yukseklikte kiyi (sahte yukseklikte kara); kiyi, deniz, enlem81 sahte
// yukseklikte de su (44. boylamin dogusu); meridyen: Fiji ve Aleutlar (kutu 180. meridyeni keser), acik deniz
const YERLER27 = [
  ['ova', 39.0, 35.0], ['sehir', 41.02, 28.95], ['kiyi', 40.0, 49.45], ['bogaz', 41.05, 29.03], ['deniz', 42.0, 50.8],
  ['fiyort', 61.15, 6.2], ['ada', 64.1, -21.9], ['beyrut', 33.72, 35.42], ['enlem81', 81.0, 57.25], ['meridyen', -16.8, 179.96],
  ['meridyen-bati', 52.0, -179.97], ['meridyen-acik', 0.1, 179.9],
];
const ARAZI27 = [['sahte', 0.28], ['alcak', 0.3], ['404', 0.12], ['kirik', 0.1], ['kapali', 0.2]];

export function senaryo27(r, i) {
  const sc = senaryo(r, i);
  const [yer, enlem, boylam] = YERLER27[Math.floor(r() * YERLER27.length)];
  let x = r();
  let arazi = 'kapali';
  for (const [ad, p] of ARAZI27) { if (x < p) { arazi = ad; break; } x -= p; }
  return { ...sc, yer, enlem, boylam, arazi };
}

// SPEC-v27 2.9 (--genis): yalniz genis kume senaryolari. senaryo27'nin yeri ve arazisi; boy buyuk (60 x 60 ya da 120 x 120),
// temasli, 2,5-12 km halka, dogrudan ates menzili halkanin 4,5-6,5 kati (en cok 100 km): yakin ciftler genis alana yayilir, kutu isci
// yolunun sinirini asar
export function senaryo27Genis(r, i) {
  const sc = senaryo27(r, i);
  const n = r() < 0.2 ? 60 : 120;
  const yayilim = 2.5 + r() * 9.5;
  return { ...sc, boy: 'buyuk', temas: true, nA: n, nB: n, aralik: 0.02 + r() * 0.15, yayilim, menzil: Math.min(100, Math.round(yayilim * (4.5 + r() * 2))) };
}

const tabanKiyi = (T) => T.__kiyi;

// Tek agacta sunucu yolu (kos gibi) ve applyOp sonrasi oturum. Saat prepare ve applyOp boyunca ayni sabitte (iki agacta ayni)
async function kos27(T, terrain, { s, admin, op }, motor) {
  const engine = {
    simulateBattle: motor, pairTerrain: terrain.pairTerrain, pathWater: terrain.pathWater, landRoute: terrain.landRoute,
    farPair: terrain.farPair, pointTerrain: terrain.pointTerrain, worker: false,
    ...(typeof terrain.pairMany === 'function' ? { pairMany: terrain.pairMany } : {}),
  };
  const runner = T.war.createWarRunner();
  const ctx = {};
  const o = structuredClone(op);
  let arazi = '';
  let araziMs = 0;
  const tfb = async (sides, pairTerrain, _wait, helpers) => {
    const t0 = performance.now();
    const out = await T.bt.terrainForBattle(sides, pairTerrain, 3600000, helpers);
    araziMs = performance.now() - t0;
    arazi = sirali(out);
    return out;
  };
  const saat = Date.now;
  Date.now = () => SABIT_SAAT;
  let rapor;
  let oturum;
  try {
    await runner.prepare({ s, sid: 'esdeger', op: o, ctx, war: engine, terrainForBattle: tfb });
    ctx.civil = { civilianEstimate: T.civil.civilianEstimate, newsText: T.civil.newsText, places: T.places };
    try {
      const res = T.ops.applyOp(s, s.profiles.find((p) => p.id === admin.id), o, ctx);
      const { createdAt, ...rest } = res.data.battle;
      rapor = JSON.stringify(rest);
    } catch (e) {
      rapor = `HATA ${e.message}`;
    }
    oturum = JSON.stringify(s);
  } finally {
    Date.now = saat;
  }
  return { rapor, arazi, oturum, araziMs };
}
const SABIT_SAAT = Date.UTC(2026, 10, 27, 12, 0, 0);

const ayni3 = (x, y) => x.rapor === y.rapor && x.arazi === y.arazi && x.oturum === y.oturum;
const fark3 = (x, y) => ['rapor', 'arazi', 'oturum'].filter((k) => x[k] !== y[k]);

export async function denetle27({ sayi = 2400, tohum = 27, eski = null, ref = '2a8b957', yaz = () => {}, farkKlasoru = null, bas = 0, son = Infinity, tamHizli = false, genis = false, araziler = null, yalnizA = false, genisSart = false } = {}) {
  const eskiKok = eski || tabanYamala(eskiKur(ref));
  if (eski) { // verilen kopya yamali mi
    const src = fs.readFileSync(path.join(eskiKok, 'server', 'terrain.js'), 'utf8');
    if (!src.includes('__kiyi: kiyi')) tabanYamala(eskiKok);
  }
  const Y = await agac(KOK);
  const E = await agac(eskiKok);
  const { countryLookup } = Y.terrain;
  const tamCevap = countryLookup(JSON.parse(fs.readFileSync(path.join(KOK, 'public', 'data', 'countries-50m.geojson'), 'utf8')));
  const { sahteYukseklik, alcakYukseklik } = await import('./cephe-hiz.mjs');
  const fetchler = {
    sahte: sahteFetch(sahteYukseklik), alcak: sahteFetch(alcakYukseklik), 404: bozukFetch(sahteFetch(sahteYukseklik)),
    kirik: bozukFetch(sahteFetch(alcakYukseklik), { hata: true }), kapali: agYok,
  };
  // Ornekler: [yeni, taban onbellek acik, taban onbelleksiz (A), taban yeniden oynatma]. kirik kipinde her senaryo taze
  const ornek = (kip) => {
    const fetchImpl = fetchler[kip];
    const yeni = Y.terrain.createTerrain({ fetchImpl });
    const acik = E.terrain.createTerrain({ fetchImpl });
    tabanKiyi(acik).ilk = new Map();
    const kapali = E.terrain.createTerrain({ fetchImpl });
    tabanKiyi(kapali).memo = false;
    tabanKiyi(kapali).tamMemo = new Map();
    if (tamHizli) tabanKiyi(kapali).tam = tamCevap;
    const oyna = E.terrain.createTerrain({ fetchImpl });
    tabanKiyi(oyna).memo = false;
    tabanKiyi(oyna).tam = tamCevap;
    return { yeni, acik, kapali, oyna };
  };
  const kalici = Object.fromEntries(Object.keys(fetchler).filter((k) => k !== 'kirik').map((k) => [k, ornek(k)]));
  const r = rng(tohum);
  const sonuc = {
    sayi: 0, A: { ayni: 0, farkli: [] }, B: { ayni: 0, farkli: 0, aciklanan: 0, aciklanmayan: [], noktalar: 0, ornek: [], komsuTutmayan: 0 },
    dagilim: {}, ciftler: 0, isciYolu: 0, sureMs: 0, enUzun: { yeni: 0, tam: 0 }, temizleme: 0,
    genisYolu: 0, genisCift: 0, atlanan: 0, // SPEC-v27 2.9: genis kume (pairMany kabul etmedi, ciftler seritlerde) senaryo ve ciftleri
  };
  const t0 = performance.now();
  for (let i = 0; i < sayi; i++) {
    const sc = genis ? senaryo27Genis(r, i) : senaryo27(r, i);
    if (i < bas || i >= son) continue;
    if (araziler && !araziler.includes(sc.arazi)) { sonuc.atlanan += 1; continue; } // --arazi: yalniz bu arazi kipleri
    const kurulu = kur(Y, sc);
    const cache = new Map();
    const motor = (simulate) => (input) => {
      const key = Y.war.stableJson(input);
      if (!cache.has(key)) cache.set(key, simulate(input));
      return structuredClone(cache.get(key));
    };
    const O = sc.arazi === 'kirik' ? ornek('kirik') : kalici[sc.arazi];
    let coklu = 0;
    const many = O.yeni.pairMany;
    const st = {};
    const izle = { ...O.yeni, pairMany: (list, o) => {
      const res = many(list, { ...o, stats: st });
      if (res) coklu += list.length;
      else if (list.length >= Y.terrain.PAIR_MANY_MIN) st.genis = list.length; // SPEC-v27 2.9: genis kume, ciftler seritlerde
      return res;
    } };
    const kopya = () => ({ ...kurulu, s: structuredClone(kurulu.s) });
    const y = await kos27(Y, izle, kopya(), motor(Y.combat.simulateBattle));
    if (st.genis) { sonuc.genisYolu += 1; sonuc.genisCift += st.genis; }
    else if (genisSart) { sonuc.atlanan += 1; continue; } // --genis-sart: genis kume olmayan senaryoda taban kosmaz
    // (A) onbelleksiz taban
    tabanKiyi(O.kapali).sayac = 0;
    const a = await kos27(E, O.kapali, kopya(), motor(E.combat.simulateBattle));
    // (B) taban oldugu gibi; onbellek cevaplari tam cevapla karsilastirilir
    const yanlis = new Map(); // cagri no -> onbellek cevabi
    const yanlisNokta = new Map(); // "enlem,boylam" -> onbellek cevabi (ayni noktaya iki farkli cevap: celiski)
    let celiski = 0;
    const kayit = [];
    const K = tabanKiyi(O.acik);
    K.sayac = 0;
    const temiz0 = K.temizlendi;
    K.olay = (no, p, cevap, anahtar, ilk) => {
      const t = tamCevap(p);
      if (t === cevap) return;
      yanlis.set(no, cevap);
      const nk = `${p.lat},${p.lng}`;
      if (yanlisNokta.has(nk) && yanlisNokta.get(nk) !== cevap) celiski += 1;
      yanlisNokta.set(nk, cevap);
      // komsu: hucreyi dolduran ilk nokta (onbellegin verdigi cevap onun tam cevabidir), uzaklik metre
      const komsu = ilk ? { lat: ilk[0], lng: ilk[1], m: Math.round(Y.combat.haversineKm(p, { lat: ilk[0], lng: ilk[1] }) * 1000), tam: tamCevap({ lat: ilk[0], lng: ilk[1] }) } : null;
      if (komsu && komsu.tam !== cevap) sonuc.B.komsuTutmayan += 1;
      if (kayit.length < 50) kayit.push({ no, lat: p.lat, lng: p.lng, onbellek: cevap, tam: t, hucre: anahtar, komsu });
    };
    let b;
    if (yalnizA) { // --yalniz-a: (B) kosmaz, yalniz onbelleksiz tabanla karsilastirma
      K.olay = null;
      b = y;
    } else {
      try { b = await kos27(E, O.acik, kopya(), motor(E.combat.simulateBattle)); } finally { K.olay = null; }
    }
    if (K.temizlendi !== temiz0) sonuc.temizleme += 1;
    sonuc.sayi += 1;
    const k = `${sc.boy}/${sc.temas ? 'temasli' : 'temassiz'}/${sc.ilerleme ? 'ilerlemeli' : 'ilerlemesiz'}/${sc.yer}/${sc.arazi}`;
    sonuc.dagilim[k] = (sonuc.dagilim[k] || 0) + 1;
    sonuc.ciftler += kurulu.op.sideA.length * kurulu.op.sideB.length;
    sonuc.isciYolu += coklu;
    sonuc.enUzun = { yeni: Math.max(sonuc.enUzun.yeni, Math.round(y.araziMs)), tam: Math.max(sonuc.enUzun.tam, Math.round(a.araziMs)) };
    if (ayni3(y, a)) sonuc.A.ayni += 1;
    else {
      const fark = { no: i, senaryo: k, alanlar: fark3(y, a), isci: coklu, genis: st.genis };
      sonuc.A.farkli.push(fark);
      yaz(`FARK-A ${JSON.stringify(fark)}`);
      if (farkKlasoru) {
        fs.mkdirSync(farkKlasoru, { recursive: true });
        fs.writeFileSync(path.join(farkKlasoru, `A-${i}.json`), JSON.stringify({ fark, sc, yeni: y, tam: a }));
      }
    }
    if (ayni3(y, b)) sonuc.B.ayni += 1;
    else {
      sonuc.B.farkli += 1;
      // Yeniden oynatma: once nokta anahtariyla (o noktanin her sorgusuna onbellegin verdigi cevap; senaryo icinde onbellek
      // temizlenmediyse bir nokta hep ayni cevabi alir), tutmazsa cagri sirasiyla. Ilerlemeli senaryoda yol denetimleri eszamanli
      // kosar; doseme bellegi farkli ornekte bu islerin sirasi, dolayisiyla cagri numaralari kayabilir
      let tutar = false;
      let yol = null;
      if (yanlis.size) {
        const R = tabanKiyi(O.oyna);
        for (const [ad, ayar] of [['nokta', () => { R.zorlaNokta = yanlisNokta; }], ['sira', () => { R.zorla = yanlis; }]]) {
          if (ad === 'nokta' && celiski) continue;
          R.sayac = 0;
          ayar();
          let c;
          try { c = await kos27(E, O.oyna, kopya(), motor(E.combat.simulateBattle)); } finally { R.zorla = null; R.zorlaNokta = null; }
          if (ayni3(c, b)) { tutar = true; yol = ad; break; }
        }
      }
      const kaydi = { no: i, senaryo: k, alanlar: fark3(y, b), noktaSayisi: yanlis.size, oynatma: yol, celiski, noktalar: kayit.slice(0, 5) };
      sonuc.B.noktalar += yanlis.size;
      if (tutar) {
        sonuc.B.aciklanan += 1;
        if (sonuc.B.ornek.length < 30) sonuc.B.ornek.push(kaydi);
      } else {
        sonuc.B.aciklanmayan.push(kaydi);
        yaz(`ACIKLANMAYAN-B ${JSON.stringify(kaydi)}`);
      }
      if (farkKlasoru) {
        fs.mkdirSync(farkKlasoru, { recursive: true });
        fs.writeFileSync(path.join(farkKlasoru, `B-${i}.json`), JSON.stringify({ ...kaydi, tumNoktalar: kayit, tutar }));
      }
    }
    if ((sonuc.sayi) % (genis ? 10 : 50) === 0) yaz(`${i + 1}/${sayi}: A ayni ${sonuc.A.ayni} farkli ${sonuc.A.farkli.length}; B ayni ${sonuc.B.ayni} farkli ${sonuc.B.farkli} (aciklanan ${sonuc.B.aciklanan}, aciklanmayan ${sonuc.B.aciklanmayan.length}) (${Math.round((performance.now() - t0) / 1000)} sn)`);
  }
  sonuc.sureMs = Math.round(performance.now() - t0);
  if (!eski) fs.rmSync(eskiKok, { recursive: true, force: true });
  return sonuc;
}

// sira kipi: ayni surecte, ayni arazi orneginde catisma sirasi. A ve B Bogaz'da (alcak yukseklik), B'nin ikonlari A'ninkilerden 35 m
// uzakta (ayni 0,001 derecelik hucreler); buyuk 40 x 40. Her dizi taze ornekle baslar. Donen { yeni: {...}, taban: {...} }:
// her catismanin her dizideki rapor+arazi+oturum ozeti
export async function siraDenetle({ eski = null, ref = '2a8b957', yaz = () => {} } = {}) {
  const eskiKok = eski || tabanYamala(eskiKur(ref));
  const Y = await agac(KOK);
  const E = await agac(eskiKok);
  const { alcakYukseklik } = await import('./cephe-hiz.mjs');
  const fetchImpl = sahteFetch(alcakYukseklik);
  const temel = { no: 0, boy: 'buyuk', tema: 'kara', temas: true, ilerleme: false, arazi: 'alcak', yer: 'bogaz', seed: 7 };
  const catismalar = {
    A: { ...temel, enlem: 41.05, boylam: 29.0, nA: 16, nB: 16, aralik: 0.06, yayilim: 0.8, r2: 11 },
    B: { ...temel, enlem: 41.0503, boylam: 29.0004, nA: 16, nB: 16, aralik: 0.06, yayilim: 0.8, r2: 11 },
    buyuk: { ...temel, enlem: 41.06, boylam: 29.01, nA: 40, nB: 40, aralik: 0.05, yayilim: 1.5, r2: 12 },
  };
  const diziler = [['A'], ['B'], ['B', 'A'], ['A', 'B'], ['buyuk', 'B', 'A'], ['buyuk', 'A', 'B']];
  // Her catisma bir kez kurulur (kimlikler bir kez cekilir), her kosuya kopyasi gider; ayni motor girdisine ayni rapor
  const kurulu = Object.fromEntries(Object.entries(catismalar).map(([k, sc]) => [k, kur(Y, sc)]));
  const cache = new Map();
  const motor = (input) => {
    const key = Y.war.stableJson(input);
    if (!cache.has(key)) cache.set(key, Y.combat.simulateBattle(input));
    return structuredClone(cache.get(key));
  };
  const sonuc = {};
  for (const [ad, T] of [['yeni', Y], ['taban', E]]) {
    const ozetler = { A: [], B: [] };
    for (const dizi of diziler) {
      const terrain = T.terrain.createTerrain({ fetchImpl });
      for (const c of dizi) {
        const res = await kos27(T, terrain, { ...kurulu[c], s: structuredClone(kurulu[c].s) }, motor);
        if (c in ozetler) ozetler[c].push({ dizi: dizi.join(' > '), rapor: ozet(res.rapor), arazi: ozet(res.arazi), oturum: ozet(res.oturum) });
      }
    }
    const farkli = (c) => ['rapor', 'arazi', 'oturum'].some((k) => new Set(ozetler[c].map((x) => x[k])).size > 1);
    sonuc[ad] = {
      A: ozetler.A, B: ozetler.B,
      degisti: ['A', 'B'].filter(farkli),
    };
    yaz(`${ad}: ${JSON.stringify(sonuc[ad])}`);
  }
  if (!eski) fs.rmSync(eskiKok, { recursive: true, force: true });
  return sonuc;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && argv('kip', 'esdeger') === 'v27') {
  const json = process.argv.includes('--json');
  denetle27({
    sayi: Number(argv('sayi', 2400)) || 2400, tohum: Number(argv('tohum', 27)) || 27, eski: argv('eski', null), ref: argv('ref', '2a8b957'),
    farkKlasoru: argv('fark', null), bas: Number(argv('bas', 0)) || 0, son: Number(argv('son', Infinity)) || Infinity,
    tamHizli: process.argv.includes('--tam-hizli'), yaz: json ? (m) => console.error(m) : (m) => console.log(m),
    genis: process.argv.includes('--genis'), yalnizA: process.argv.includes('--yalniz-a'), genisSart: process.argv.includes('--genis-sart'), araziler: argv('arazi', null) ? argv('arazi', null).split(',') : null,
  }).then((s) => {
    if (json) console.log(JSON.stringify(s, null, 1));
    else {
      console.log(`senaryo ${s.sayi}; cift ${s.ciftler}, isci yolundan ${s.isciYolu}; ${Math.round(s.sureMs / 1000)} sn`);
      console.log(`genis kume (pairMany kabul etmedi, seritlerde) senaryo ${s.genisYolu}, cift ${s.genisCift}; arazi filtresiyle atlanan ${s.atlanan}`);
      console.log(`(A) onbelleksiz tabanla: ayni ${s.A.ayni}, farkli ${s.A.farkli.length}`);
      console.log(`(B) taban oldugu gibi: ayni ${s.B.ayni}, farkli ${s.B.farkli}, onbellek noktalariyla aciklanan ${s.B.aciklanan}, aciklanmayan ${s.B.aciklanmayan.length}; yanlis onbellek cevabi ${s.B.noktalar} (cevabi komsunun tam cevabi olmayan ${s.B.komsuTutmayan}); onbellek temizlenen senaryo ${s.temizleme}`);
      console.log(`en uzun arazi adimi: yeni ${s.enUzun.yeni} ms, onbelleksiz taban ${s.enUzun.tam} ms`);
      for (const [k, v] of Object.entries(s.dagilim).sort()) console.log(`  ${k}: ${v}`);
      for (const f of s.A.farkli) console.log('FARK-A', JSON.stringify(f));
      for (const f of s.B.aciklanmayan) console.log('ACIKLANMAYAN-B', JSON.stringify(f));
      for (const f of s.B.ornek) console.log('ACIKLANAN-B', JSON.stringify(f));
    }
    process.exit(s.A.farkli.length || s.B.aciklanmayan.length ? 1 : 0);
  }).catch((e) => { console.error(e); process.exit(2); });
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url) && argv('kip', 'esdeger') === 'sira') {
  siraDenetle({ eski: argv('eski', null), ref: argv('ref', '2a8b957'), yaz: (m) => console.log(m) })
    .then((s) => { console.log(JSON.stringify(s, null, 1)); process.exit(s.yeni.degisti.length ? 1 : 0); })
    .catch((e) => { console.error(e); process.exit(2); });
} else if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const json = process.argv.includes('--json');
  denetle({
    sayi: Number(argv('sayi', 2000)) || 2000, tohum: Number(argv('tohum', 1)) || 1, eski: argv('eski', null), ref: argv('ref', '007d4fc'),
    farkKlasoru: argv('fark', null), bas: Number(argv('bas', 0)) || 0, eskiOnce: process.argv.includes('--eski-once'), boy: argv('boy', null),
    yaz: json ? () => {} : (m) => console.log(m),
  }).then((s) => {
    if (json) console.log(JSON.stringify(s, null, 1));
    else {
      console.log(`senaryo ${s.sayi}, ayni ${s.ayni}, farkli ${s.farkli.length}; cift ${s.ciftler}, isci yolundan ${s.isciYolu}; ${Math.round(s.sureMs / 1000)} sn`);
      console.log(`en uzun arazi adimi: yeni ${s.enUzun.yeni} ms, eski ${s.enUzun.eski} ms; eski kodun 15 sn sinirina takilacagi senaryo ${s.eskiSinir}`);
      for (const [k, v] of Object.entries(s.dagilim).sort()) console.log(`  ${k}: ${v}`);
      for (const f of s.farkli.slice(0, 20)) console.log('FARK', JSON.stringify(f));
      for (const v of s.yavas) console.log('YAVAS', JSON.stringify(v));
    }
    process.exit(s.farkli.length ? 1 : 0);
  }).catch((e) => { console.error(e); process.exit(2); });
}
