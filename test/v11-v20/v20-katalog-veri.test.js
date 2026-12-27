// Nomos: kurgusal Model BM kriz haritasi. Zararsiz egitim yazilimi; SPEC-v20 2: hazir katalogun uygulama kopyasi.
// tools/katalog_uret.mjs docs/katalog/katalog.json'dan public/data/katalog.json uretir: kaynak adresleri ve gerekce
// sizmaz, exclude: true kayit girmez, her kayit normalizeUnitType'tan puanlari degismeden gecer, ulke adlari iki dilli.
// Commit'lenen dosya bugunku kaynaktan yeniden uretilenle bayt bayt ayni olmali. Paket arastirma klasorunu almaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  uretKatalog, katalogMetni, ulkeAdlari, UYGULAMA_ALANLARI, kayitDonustur, uret, VARSAYILAN_ULKELER,
} from '../../tools/uretim/katalog_uret.mjs';
import { normalizeUnitType, LIMITS } from '../../shared/schema.js';
import { UNIT_CATEGORIES, combatValue } from '../../shared/units.js';
import { haricMi, paketDosyalari } from '../../tools/uretim/paketle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ULKELER = ulkeAdlari(JSON.parse(read('public/data/countries-50m.geojson')));
const KAYNAK = JSON.parse(read('docs/katalog/katalog.json'));
const UYGULAMA = JSON.parse(read('public/data/katalog.json'));

function kayit(ek = {}) {
  return {
    id: 'tank-deneme-1', name: 'Deneme tankı', nameEn: 'Test tank', category: 'tank', bloc: 'east', origin: 'SU',
    serviceFrom: 1973, serviceTo: null,
    scores: { health: 60, damage: 62, armor: 58, speed: 55, accuracy: 50, defense: 52 },
    multiplier: 1, rangeKm: 3, desc: 'Kısa tanım.', descEn: 'Short description.',
    sources: ['https://ornek.invalid/kaynak'], rationale: 'Gizli gerekçe', variantOf: 'tank-taban', value: 0, rank: 1, klasman: 'B', ...ek,
  };
}
const degerli = (r) => ({ ...r, value: combatValue(normalizeUnitType(r)) });

test('uretici: yalniz uygulama alanlari; sources, rationale, variantOf ve exclude kaydi girmez', () => {
  const k = uretKatalog({ version: 1, generated: '2026-11-22', categories: {
    tank: [degerli(kayit()), degerli(kayit({ id: 'tank-dislanan', exclude: true, rank: 2 }))],
  } }, { ulkeler: ULKELER });
  assert.equal(k.count, 1);
  assert.deepEqual(Object.keys(k.records[0]), [...UYGULAMA_ALANLARI]);
  const metin = katalogMetni(k);
  for (const yasak of ['sources', 'rationale', 'variantOf', 'exclude', 'ornek.invalid', 'Gizli gerekçe', 'tank-dislanan']) {
    assert.ok(!metin.includes(yasak), yasak);
  }
  assert.deepEqual(k.origins, { SU: { name: 'Sovyetler Birliği', nameEn: 'Soviet Union' } });
  assert.equal(k.standard, 'docs/katalog/STANDART.md');
});

// V-2: dislanan kayittan sonra sira kategori icinde yeniden verilir (arayuz #rank gosterir, atlama olmaz)
test('uretici: exclude kaydindan sonra kategori ici sira 1..n bosluksuz', () => {
  const k = uretKatalog({ version: 1, generated: '2026-11-22', categories: {
    tank: [degerli(kayit({ id: 'tank-a', rank: 1 })), degerli(kayit({ id: 'tank-b', rank: 2, exclude: true })), degerli(kayit({ id: 'tank-c', rank: 3 }))],
    ifv: [degerli(kayit({ id: 'ifv-a', category: 'ifv', rank: 1, scores: { health: 50, damage: 50, armor: 30, speed: 50, accuracy: 50 } }))],
  } }, { ulkeler: ULKELER });
  assert.deepEqual(k.records.map((r) => [r.id, r.rank]), [['tank-a', 1], ['tank-c', 2], ['ifv-a', 1]]);
});

test('uygulama kopyasi: her kategoride sira 1..n bosluksuz', () => {
  const sira = new Map();
  for (const r of UYGULAMA.records) {
    const beklenen = (sira.get(r.category) || 0) + 1;
    assert.equal(r.rank, beklenen, r.id);
    sira.set(r.category, beklenen);
  }
});

// U-4, V-1, V-3: tanimlarda gercek teknik sayi yok (hiz sinifi, kalibre, agirlik sinifi; STANDART 5) ve duman takiminin
// yasakli sozcukleri (test/v17-adlandirma.test.js TR_TUR, EN_ROUND) gecmez. Kalibre adda kunye olarak kalabilir
const TR_TUR = /(^|[^\p{L}])[Tt]ur(lar)?(ı|u|ın|un|a|da|dan|daki|la|ıyla|uyla|ının|unun|ına|una|ında|unda|ından|undan|ını|unu|lu|suz)?(?![\p{L}])/u;
const EN_ROUND = /\b[Rr]ounds?\b/;
const TEKNIK = /\bMach\b|\d\s?mm\b|\d\s?(inç|inch|ton|tonluk|tonne)\b|\d[.,]?\d*-(inch|ton)\b|\d\s?(knot|km\/h|kg|hp)\b/i;
test('uygulama kopyasi: tanimlarda teknik sayi ve yasakli sozcuk yok', () => {
  const bozuk = [];
  for (const r of UYGULAMA.records) {
    for (const f of ['desc', 'descEn']) if (TEKNIK.test(r[f])) bozuk.push(`${r.id}.${f}: ${r[f].match(TEKNIK)[0]}`);
    for (const f of ['name', 'desc']) if (TR_TUR.test(r[f])) bozuk.push(`${r.id}.${f}: tur`);
    for (const f of ['nameEn', 'descEn']) if (EN_ROUND.test(r[f])) bozuk.push(`${r.id}.${f}: round`);
  }
  assert.deepEqual(bozuk, []);
});

test('uretici: gecersiz kayit kimligiyle iki dilli hata verir', () => {
  const durum = [
    [{ category: 'yok' }, /category/],
    [{ scores: { health: 60, damage: 62, armor: 58, speed: 55, accuracy: 50, defense: 52, stealth: 9 } }, /scores/],
    [{ scores: { health: 160, damage: 62, armor: 58, speed: 55, accuracy: 50, defense: 52 } }, /scores/],
    [{ multiplier: 9 }, /multiplier/],
    [{ id: 'Buyuk Harf' }, /id/],
    [{ bloc: 'neutral' }, /bloc/],
    [{ serviceTo: 1960 }, /serviceTo/],
    [{ klasman: 'Z' }, /klasman/],
  ];
  for (const [ek, kalip] of durum) {
    const r = { ...degerli(kayit()), ...ek };
    assert.throws(() => kayitDonustur(r), (e) => kalip.test(e.message) && typeof e.messageEn === 'string' && e.messageEn.length > 0, JSON.stringify(ek));
  }
  assert.throws(() => kayitDonustur({ ...degerli(kayit()), value: 1 }), /value/);
  assert.throws(() => uretKatalog({ categories: { tank: [degerli(kayit()), degerli(kayit())] } }, { ulkeler: ULKELER }), /yinelenen/);
  assert.throws(() => uretKatalog({ categories: { tank: [degerli(kayit({ origin: 'QQ' }))] } }, { ulkeler: ULKELER }),
    (e) => /QQ/.test(e.message) && /QQ/.test(e.messageEn));
});

test('gercek katalog: her kayit normalizeUnitType ile ayni puan, carpan, menzil ve deger; kimlik catalogId kurali', () => {
  const k = uretKatalog(KAYNAK, { ulkeler: ULKELER });
  assert.ok(k.count >= 900, String(k.count));
  assert.ok(k.count <= LIMITS.unitTypes * 4);
  const kategoriler = new Set(k.records.map((r) => r.category));
  // SPEC-v21: kamikaze IHA ve ucak gemisi verisi birlestirmeyle geldi; artik her kategori katalogta dolu
  for (const c of UNIT_CATEGORIES) assert.ok(kategoriler.has(c.key), c.key);
  for (const c of ['loitering_munition', 'carrier']) {
    for (const b of ['west', 'east']) assert.ok(k.records.some((r) => r.category === c && r.bloc === b), c + ' ' + b);
  }
  for (const c of kategoriler) assert.ok(UNIT_CATEGORIES.some((x) => x.key === c), c);
  for (const r of k.records) {
    const u = normalizeUnitType({ ...r, catalogId: r.id });
    assert.deepEqual(u.scores, r.scores, r.id);
    assert.equal(u.multiplier, r.multiplier, r.id);
    assert.equal(u.rangeKm, r.rangeKm, r.id);
    assert.equal(combatValue(u), r.value, r.id);
    assert.equal(u.catalogId, r.id);
    assert.ok(r.name.length <= LIMITS.name && r.nameEn.length <= LIMITS.name, r.id);
    assert.ok(k.origins[r.origin].name && k.origins[r.origin].nameEn, r.origin);
  }
  // kategori sirasi shared/units.js, kategori icinde sira (rank) artan
  const sira = UNIT_CATEGORIES.map((c) => c.key);
  for (let i = 1; i < k.records.length; i++) {
    const a = k.records[i - 1];
    const b = k.records[i];
    assert.ok(sira.indexOf(a.category) < sira.indexOf(b.category) || (a.category === b.category && a.rank < b.rank), b.id);
  }
  assert.equal(k.origins.US.nameEn, 'United States of America');
  assert.equal(k.origins.TR.name, 'Türkiye');
});

test('commit edilen public/data/katalog.json bugunku kaynaktan uretilenle bayt bayt ayni (betigi kosturun)', () => {
  const beklenen = katalogMetni(uretKatalog(KAYNAK, { ulkeler: ULKELER }));
  assert.equal(read('public/data/katalog.json'), beklenen);
  assert.ok(!read('public/data/katalog.json').includes('\r\n'));
  assert.equal(UYGULAMA.count, UYGULAMA.records.length);
});

test('betik: tekrar kosulabilir (ayni bayt), girdi yoksa iki dilli hata ve 1 koduyla durur, dosya yazmaz', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-katalog-uret-'));
  try {
    const cikti = path.join(tmp, 'k.json');
    const a = uret({ cikti });
    const ilk = fs.readFileSync(cikti);
    uret({ cikti });
    assert.ok(ilk.equals(fs.readFileSync(cikti)));
    assert.equal(a.count, UYGULAMA.count);
    assert.equal(a.bytes, ilk.length);

    const yok = path.join(tmp, 'yok.json');
    const hedef = path.join(tmp, 'hic.json');
    const r = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'katalog_uret.mjs'), '--girdi', yok, '--cikti', hedef], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stderr, /Katalog girdisi bulunamadı/);
    assert.match(r.stderr, /The catalog input not found/);
    assert.ok(!fs.existsSync(hedef));
    const s = spawnSync(process.execPath, [path.join(ROOT, 'tools', 'katalog_uret.mjs'), '--bilinmez'], { encoding: 'utf8' });
    assert.equal(s.status, 1);
    assert.match(s.stderr, /Bilinmeyen seçenek[\s\S]*Unknown option/);
    assert.ok(fs.existsSync(VARSAYILAN_ULKELER));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// SPEC-v20 7: katalog yeniden uretilir. Arastirma betikleri yollarini kendi konumlarindan cozer; depo nerede olursa
// olsun (calisma agaci ya da birlesmis ana depo) kendi kopyasina yazar, baska bir agaca yazmaz
test('arastirma betikleri: sabit yol yok; depo kopyasinda kosunca ayni katalogu ve SIRALAMA.md yi kendi kopyasina yazar', { skip: !fs.existsSync(path.join(ROOT, 'docs', 'katalog', 'arastirma')) && 'arastirma verisi bu kopyada yok' }, () => {
  const BET = path.join(ROOT, 'docs', 'katalog', 'betikler');
  for (const f of fs.readdirSync(BET).filter((x) => x.endsWith('.mjs'))) {
    const src = fs.readFileSync(path.join(BET, f), 'utf8');
    assert.ok(!/['"`][A-Za-z]:[\\/]/.test(src), `${f}: mutlak yol`);
    assert.ok(!/wt\/nomos|wt\\\\nomos/.test(src), `${f}: calisma agaci yolu`);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nomos-katalog-betik-'));
  const kok = path.join(tmp, 'depo');
  const asil = ['docs/katalog/katalog.json', 'docs/katalog/SIRALAMA.md'].map((p) => [p, fs.statSync(path.join(ROOT, p)).mtimeMs]);
  try {
    fs.cpSync(path.join(ROOT, 'shared'), path.join(kok, 'shared'), { recursive: true });
    fs.cpSync(path.join(ROOT, 'docs', 'katalog'), path.join(kok, 'docs', 'katalog'), { recursive: true });
    fs.rmSync(path.join(kok, 'docs', 'katalog', 'katalog.json'));
    fs.rmSync(path.join(kok, 'docs', 'katalog', 'SIRALAMA.md'));
    for (const b of ['build.mjs', 'md.mjs', 'check.mjs']) {
      const r = spawnSync(process.execPath, [path.join(kok, 'docs', 'katalog', 'betikler', b)], { cwd: tmp, encoding: 'utf8' });
      assert.equal(r.status, 0, `${b}: ${r.stderr}`);
    }
    assert.equal(fs.readFileSync(path.join(kok, 'docs/katalog/katalog.json'), 'utf8'), read('docs/katalog/katalog.json'));
    assert.equal(fs.readFileSync(path.join(kok, 'docs/katalog/SIRALAMA.md'), 'utf8'), read('docs/katalog/SIRALAMA.md'));
    for (const [p, m] of asil) assert.equal(fs.statSync(path.join(ROOT, p)).mtimeMs, m, `${p} depoda degisti`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('paket: uygulama kopyasi girer, docs/katalog/arastirma girmez', () => {
  assert.equal(haricMi('docs/katalog/arastirma'), true);
  assert.equal(haricMi('docs/katalog/arastirma/tank.json'), true);
  assert.equal(haricMi('public/data/katalog.json'), false);
  assert.equal(haricMi('docs/katalog/STANDART.md'), false);
  const list = paketDosyalari(ROOT);
  assert.ok(list.includes('public/data/katalog.json'));
  assert.ok(list.includes('tools/katalog_uret.mjs'));
  assert.ok(!list.some((f) => f.startsWith('docs/katalog/arastirma/')));
});
