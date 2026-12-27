// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). v17 adlandirma: arayuzde "tur" sozcugu yok.
// Harita gercek zamanli bir simulasyondur, sira tabanli oyun degildir. Haritanin kayitli ani "kayıt noktası" (EN "save
// point"), catisma hesabinin ic adimi "adım" (EN "step"). Veri alanlari (snapshots, rounds) ve islem adlari degismez;
// eski komitelerin kullanici icerigi olan adlari ("Tur 3 sonu") oldugu gibi kalir.
// Rapor: docs/denetim/paket3b-2026-11-16/v17-adlandirma.md
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nextRoundNumber, roundNameNumber, isAutoRound } from '../../public/js/rounds.js';
import { LABELS as CHRONICLE_LABELS } from '../../server/chronicle-render.js';
import { applyOp, newSessionData, makeProfile } from '../../server/ops.js';
import { createDb } from '../../server/db.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// "tur" (sira / raunt anlami) ve ekli bicimleri; "tür" (cesit), "turuncu", "kültür" eslesmez
// Son dogrulama Y-4: ek listesi cogul ve hal eklerinin hepsini kapsar (turunda, turuna, turdaki, turlarda, turlara,
// turuyla ...); kok + istege bagli cogul + istege bagli hal/iyelik eki, ardindan harf gelmez.
const TR_TUR = /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|ın|un|a|da|dan|daki|la|ıyla|uyla|ının|unun|ına|una|ında|unda|ından|undan|ını|unu|lu|suz)?(?![\p{L}])/u;
const EN_ROUND = /\b[Rr]ounds?\b/;

// Izinli istisnalar: { dosya, metin } -> gerekce. Hedef bos liste.
const ALLOWED = new Map();

function walk(dir, out = []) {
  for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory()) { if (e.name !== 'vendor' && e.name !== 'node_modules') walk(rel, out); } else if (/\.(js|mjs)$/.test(e.name)) out.push(rel);
  }
  return out;
}
const SOURCES = [...walk('public'), ...walk('shared'), ...walk('server')];

// Yorumlari bosluga cevirir (satir numaralari korunur); dizgilere dokunmaz
function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') { while (i < src.length && src[i] !== '\n') { out += ' '; i++; } continue; }
    if (c === '/' && src[i + 1] === '*') { while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) { out += src[i] === '\n' ? '\n' : ' '; i++; } out += '  '; i += 2; continue; }
    if (c === '"' || c === "'" || c === '`') {
      const q = c; out += c; i++;
      while (i < src.length && src[i] !== q) { if (src[i] === '\\') { out += src[i] + (src[i + 1] || ''); i += 2; continue; } out += src[i]; i++; }
      out += src[i] || ''; i++; continue;
    }
    out += c; i++;
  }
  return out;
}

const STR = String.raw`(?:'((?:\\.|[^'\\])*)'|"((?:\\.|[^"\\])*)"|` + '`' + String.raw`((?:\\.|[^` + '`' + String.raw`\\])*)` + '`)';
const STR2 = STR.replace(/\(\(\?:/g, '((?:'); // ikinci yakalama grubu ayni kalip
const pairRe = (prefix) => new RegExp(`${prefix}\\s*${STR}\\s*,\\s*${STR2}`, 'g');
const val = (m, from) => m[from] ?? m[from + 1] ?? m[from + 2] ?? '';

function pairsIn(file, prefixes) {
  const src = stripComments(read(file));
  const out = [];
  for (const p of prefixes) {
    for (const m of src.matchAll(pairRe(p))) {
      const line = src.slice(0, m.index).split('\n').length;
      out.push({ file, line, tr: val(m, 1), en: val(m, 4) });
    }
  }
  return out;
}

// Sablon dizgisindeki ${...} kod ifadesidir (degisken adi), metin degil
const textOf = (s) => String(s).replace(/\$\{[^}]*\}/g, ' ');

function offenders(pairs) {
  return pairs.filter((p) => (TR_TUR.test(textOf(p.tr)) || EN_ROUND.test(textOf(p.en))) && !ALLOWED.has(`${p.file}|${p.tr}`))
    .map((p) => `${p.file}:${p.line}  "${p.tr}" / "${p.en}"`);
}

test("(a) istemci ve sunucu t('tr', 'en') ciftlerinde ve iki dilli etiket dizilerinde \"tur\" / \"round\" yok", () => {
  const pairs = SOURCES.flatMap((f) => pairsIn(f, [String.raw`\bt\(`, String.raw`\[`]));
  assert.ok(pairs.length > 1500, `ciftler bulundu (${pairs.length})`);
  // ornek: kalip gercekten yakaliyor mu
  assert.ok(pairs.some((p) => p.tr === 'Kayıt noktası al' && p.en === 'Take a save point'));
  assert.ok(pairs.some((p) => p.tr === 'kayıt noktası aldı' && p.en === 'took a save point'), 'gunluk etiketi dizisi');
  assert.deepEqual(offenders(pairs), []);
});

test('(b) sunucu hata metinlerinde (fail, HttpError, { error, errorEn }) "tur" / "round" yok', () => {
  const server = SOURCES.filter((f) => f.startsWith('server/') || f.startsWith('shared/'));
  const pairs = server.flatMap((f) => pairsIn(f, [String.raw`\bfail\(`, String.raw`\bOpError\(`, String.raw`\bHttpError\(\s*\d+\s*,`, String.raw`\berror:`]));
  assert.ok(pairs.length > 300, `hata ciftleri bulundu (${pairs.length})`);
  assert.ok(pairs.some((p) => p.tr === 'Kayıt noktası bulunamadı' && p.en === 'Save point not found'));
  assert.deepEqual(offenders(pairs), []);
  // { error, errorEn } kalibi ayri satirda da olabilir: errorEn degerleri tek tek
  const bad = [];
  for (const f of server) {
    const src = stripComments(read(f));
    for (const m of src.matchAll(new RegExp(String.raw`\berrorEn:\s*${STR}`, 'g'))) if (EN_ROUND.test(textOf(val(m, 1)))) bad.push(`${f}: ${val(m, 1)}`);
  }
  assert.deepEqual(bad, []);
});

test('(a ek) kronoloji dosyasinin sabit metinleri ve bulten ozetleri', () => {
  for (const [k, v] of Object.entries(CHRONICLE_LABELS.tr)) assert.doesNotMatch(String(v), TR_TUR, `kronoloji tr.${k}`);
  for (const [k, v] of Object.entries(CHRONICLE_LABELS.en)) assert.doesNotMatch(String(v), EN_ROUND, `kronoloji en.${k}`);
  assert.equal(CHRONICLE_LABELS.tr.round, 'Kayıt noktası alındı');
  assert.equal(CHRONICLE_LABELS.en.round, 'Save point taken');
  const upd = read('public/js/updates.js');
  assert.match(upd, /`Kayıt karşılaştırması \(/);
  assert.match(upd, /`Save point comparison \(/);
});

test('(c) kayit adi onerisi: "Kayıt N"; eski "Tur N sonu", "Tur N", "Round N" adlarinin numarasi taninir', () => {
  const old3 = [
    { id: 'n_1', name: 'Tur 1 sonu', createdAt: 1 },
    { id: 'n_2', name: 'Tur 2 sonu', createdAt: 2 },
    { id: 'n_3', name: 'Tur 3 sonu', createdAt: 3 },
  ];
  assert.equal(nextRoundNumber(old3), 4, 'eski adli uc kayit: oneri Kayıt 4');
  // en buyuk numaradan devam (aradaki silinmis kayitlar ya da elle verilmis numara)
  assert.equal(nextRoundNumber([{ id: 'a', name: 'Tur 7' }, { id: 'b', name: 'Kayıt 2' }]), 8);
  assert.equal(nextRoundNumber([{ id: 'a', name: 'Kayıt 5' }, { id: 'b', name: 'Tur 2 sonu' }]), 6);
  assert.equal(nextRoundNumber([{ id: 'a', name: 'x', nameEn: 'Round 9' }]), 10);
  assert.equal(nextRoundNumber([{ id: 'a', name: '', nameEn: 'End of round 4' }]), 5);
  assert.equal(nextRoundNumber([{ id: 'a', name: 'Save point 3' }]), 4);
  // adinda numara olmayan kayitlar sayilir (eski davranis); otomatik kayitlar sayilmaz, adlari numara vermez
  assert.equal(nextRoundNumber([{ id: 'a', name: 'Açılış' }, { id: 'b', name: 'Öğle' }]), 3);
  assert.equal(nextRoundNumber([{ id: 'a', name: 'Geri yükleme öncesi (Tur 9 sonu)' }, { id: 'b', name: 'Tur 1 sonu' }]), 2);
  assert.equal(nextRoundNumber([]), 1);
  assert.equal(nextRoundNumber(null), 1);
  // "Tur" kokunu baska anlamda tasiyan ad numara vermez
  assert.equal(roundNameNumber({ name: 'Turuncu 12' }), 0);
  assert.equal(roundNameNumber({ name: 'Tur 3 sonu ve ek' }), 0);
  assert.equal(roundNameNumber({ name: 'kayıt 11' }), 11);
  // oneri metni iki pencerede de ayni
  assert.match(read('public/js/roundend.js'), /t\('Kayıt \{n\}', 'Save point \{n\}', \{ n \}\)/);
  assert.match(read('public/js/panels/log.js'), /const n = nextRoundNumber\(snapshots \|\| \[\]\);/);
  assert.match(read('public/js/panels/log.js'), /t\('Kayıt \{n\}', 'Save point \{n\}', \{ n \}\)/);
});

test('(c ek) otomatik kayit tanima degismedi', () => {
  assert.equal(isAutoRound({ name: 'Geri yükleme öncesi (Tur 1 sonu)' }), true);
  assert.equal(isAutoRound({ name: 'x', nameEn: 'Before restore (x)' }), true);
  assert.equal(isAutoRound({ name: 'Tur 1 sonu' }), false);
});

test('(d) eski bicimli adlari olan komite yuklenip kaydedilince adlar degismez', async () => {
  const FAKE_HASH = 'scrypt$AAAAAAAAAAAAAAAAAAAAAA$BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
  const admin = makeProfile({ username: 'masa', displayName: 'Kriz Masası', role: 'admin', passHash: FAKE_HASH });
  const s = newSessionData({ name: 'Eski Komite', admin });
  s.code = 'ADLAR1';
  const names = [
    ['Tur 1 sonu', ''],
    ['Tur 2', 'Round 2'],
    ['Kriz turu 12.11.2026', 'Crisis round 12/11/2026'],
    ['', 'End of round 4'],
  ];
  for (const [name, nameEn] of names) applyOp(s, admin, { kind: 'snapshot:create', name, nameEn });
  // eski surumun otomatik kaydi: auto alani yok, addan taninir
  const auto = structuredClone(s.snapshots[0]);
  auto.id = 'n_eskiotomatik1';
  auto.name = 'Geri yükleme öncesi (Tur 1 sonu)';
  auto.nameEn = '';
  delete auto.auto;
  s.snapshots.push(auto);
  const before = s.snapshots.map((n) => [n.id, n.name, n.nameEn]);
  assert.ok(s.snapshots.every((n) => n.data), 'eski bicim: icerik baslikta');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-v17ad-'));
  const origWarn = console.warn;
  console.warn = () => {};
  try {
    fs.mkdirSync(path.join(dir, 'sessions'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'sessions', `${s.id}.json`), JSON.stringify(s));
    const db = createDb(dir);
    assert.equal(db.load(), 1);
    const live = db.get(s.id);
    assert.deepEqual(live.snapshots.map((n) => [n.id, n.name, n.nameEn]), before, 'yuklemede adlar ayni');
    assert.equal(live.snapshots.find((n) => n.id === 'n_eskiotomatik1').auto, true, 'eski otomatik kayit taninir');
    assert.equal(nextRoundNumber(live.snapshots), 5, 'eski adlardan sonra oneri Kayıt 5');
    db.save(s.id);
    await db.flush({ final: true });
    const disk = JSON.parse(fs.readFileSync(path.join(dir, 'sessions', `${s.id}.json`), 'utf8'));
    assert.deepEqual(disk.snapshots.map((n) => [n.id, n.name, n.nameEn]), before, 'kaydedilen dosyada adlar ayni');
    for (const [id, name, nameEn] of before) {
      const doc = JSON.parse(fs.readFileSync(path.join(dir, 'snapshots', s.id, `${id}.json`), 'utf8'));
      assert.deepEqual([doc.name, doc.nameEn], [name, nameEn], `kayit dosyasi ${id}`);
    }
  } finally {
    console.warn = origWarn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- son dogrulama Y-4: kapi genisletildi

test('(e) kalip: ekli bicimleri yakalar, baska sozcuklere takilmaz', () => {
  for (const w of ['tur', 'Tur', 'turu', 'turun', 'tura', 'turda', 'turdan', 'turdaki', 'turla', 'turuyla', 'turunun', 'turuna',
    'turunda', 'turundan', 'turunu', 'turlar', 'turları', 'turların', 'turlara', 'turlarda', 'turlardan', 'turlarına', 'turlarıyla',
    'Bu turda kayıp yok.', '"Tur 3 sonu"', 'kriz turuna dön']) assert.match(w, TR_TUR, w);
  for (const w of ['tür', 'türü', 'türler', 'turuncu', 'kültür', 'oluştur', 'Oturumu oluştur', 'turist', 'turnuva', 'altyapı türünde',
    'doldurun', 'durur', 'Katmanı kaldırın', 'unsur', 'yapıştır']) assert.doesNotMatch(w, TR_TUR, w);
  for (const w of ['round', 'Rounds', 'each round']) assert.match(w, EN_ROUND, w);
  for (const w of ['around', 'ground', 'background', 'rounded']) assert.doesNotMatch(w, EN_ROUND, w);
});

// Yorumsuz kaynakta gecen BUTUN dizgi sabitleri (tek dilli olanlar dahil). Sablon dizgisinde ${...} koddur.
function stringsIn(file) {
  const src = stripComments(read(file));
  const out = [];
  for (const m of src.matchAll(new RegExp(STR, 'g'))) {
    const text = textOf(val(m, 1));
    // Satir asan eslesme dizgi degil, ayristirmanin kaymasidir (duzenli ifade sabitindeki tirnak, ic ice sablon):
    // sayilmaz. Cok satirli sablon metinleri (a) ve (b) ciftleriyle ve kronoloji etiketleriyle ayrica sinanir.
    if (text.includes('\n')) continue;
    out.push({ file, line: src.slice(0, m.index).split('\n').length, text });
  }
  return out;
}

// Dizgi olarak gecen ama ekrana cikmayan ya da bilerek eski adi tasiyan yerler. Anahtar: dosya, deger: gerekce.
const TR_STRING_ALLOWED = new Map();

test('(f) hicbir dizgi sabitinde (tek dilli olanlar dahil) "tur" yok; tools/ ve index.html dahil', () => {
  const files = [...SOURCES, ...walk('tools')];
  const all = files.flatMap(stringsIn);
  assert.ok(all.length > 8000, `dizgiler bulundu (${all.length})`);
  // kalip gercekten tek dilli dizgileri de goruyor mu (konsol satiri, ic hata metni)
  assert.ok(all.some((x) => x.file === 'public/js/round-actions.js' && x.text.startsWith('[kayitlar] ')));
  assert.ok(all.some((x) => x.file === 'server/snapshots.js' && x.text === 'kayit icerigi yok'));
  const bad = all.filter((x) => TR_TUR.test(x.text) && !TR_STRING_ALLOWED.has(x.file)).map((x) => `${x.file}:${x.line}  ${x.text.slice(0, 90)}`);
  assert.deepEqual(bad, []);
  // index.html: etiketler disindaki metin ve gorunur oznitelikler
  const html = read('public/index.html').replace(/<!--[\s\S]*?-->/g, ' ').replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ');
  const visible = [html.replace(/<[^>]*>/g, ' ')];
  for (const m of html.matchAll(/\b(?:title|aria-label|placeholder|alt|value|content)="([^"]*)"/g)) visible.push(m[1]);
  for (const v of visible) {
    assert.doesNotMatch(v, TR_TUR, `index.html: ${v.trim().slice(0, 80)}`);
    assert.doesNotMatch(v, EN_ROUND, `index.html: ${v.trim().slice(0, 80)}`);
  }
});

test('(g) README ve kılavuzlar: "tur" yalniz eski kayit adi ornegi olarak, tirnak icinde gecer', () => {
  const bad = [];
  for (const f of ['README.md', 'docs/tr/KILAVUZ.md', 'docs/en/MANUAL.md', 'docs/tr/ORTAM-DEGISKENLERI.md', 'docs/en/ENVIRONMENT.md']) {
    const src = read(f);
    const lines = src.split('\n');
    lines.forEach((ln, i) => {
      // eski surumlerin verdigi adlar kullanici icerigidir; README bunlari tirnak icinde ornek verir
      const rest = ln.replace(/"Tur \d+( sonu)?"/g, ' ');
      if (TR_TUR.test(rest)) bad.push(`${f}:${i + 1}  ${ln.slice(0, 100)}`);
    });
    assert.doesNotMatch(src, EN_ROUND, f);
  }
  assert.deepEqual(bad, []);
});
