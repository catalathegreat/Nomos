// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v47 A5: ekranda "devlet" yerine "ülke" ("state" yerine "country").
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
// Gercek anlami olanlar: devlet denetimi ve bütçesi, makam adlari, resmi göstergenin adi, grup basligi, arama sozcukleri
const REAL = [/[Dd]evlet (denetimi|bütçesi|başkanı|Başkanı)/g, /Devlet ve güvenlik/g, /Devletin etkinliği/g, /devlet denetimine/g];
// Ingilizcede ulke anlamina gelen kullanim: "a state", "the state that", "hidden state" (hal, durum anlami degil)
const EN = /\b(country or state|countries or states|Hidden state|Deleted state|deleted state|Fragile state|the state (that|it was)|see this state|code or a state|State not found)\b/;

const files = (dir) => readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(`${dir}/${e.name}`) : e.name.endsWith('.js') ? [`${dir}/${e.name}`] : []));
const texts = (src) => [...src.replace(/(^|\s)\/\/.*$/gm, '').matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2]);

test('ekranda ve hata metinlerinde "devlet" ülke anlamında geçmez', () => {
  const bad = [];
  for (const f of [...files('public/js'), ...files('shared'), ...files('server')]) {
    if (f.endsWith('xlsx.js') || f === 'shared/common-names.js') continue; // ikincisi yalniz arama sozcukleri: ulkelerin resmi adlari, ekrana yazilmaz
    for (const s of texts(readFileSync(path.join(root, f), 'utf8'))) {
      const left = REAL.reduce((x, re) => x.replace(re, ''), s);
      if (/[Dd]evlet/.test(left) || EN.test(s)) bad.push(`${f}: ${s.slice(0, 90)}`);
    }
  }
  assert.deepEqual(bad, []);
});

test('kılavuzlar hazır ülke tiplerini ekrandaki adıyla yazar', () => {
  for (const f of ['README.md', 'BENİ OKU.txt']) {
    const text = readFileSync(path.join(root, f), 'utf8').replace(/\s+/g, ' ');
    assert.ok(text.includes('Fragile country') && text.includes('Kırılgan ülke'), f);
    assert.ok(!/Fragile state|Kırılgan devlet/.test(text), f);
  }
});
