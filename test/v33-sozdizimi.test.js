// Zorby Map: kurgusal Model BM kriz haritasi; zararsiz egitim yazilimi. v33 2b dersi: kaynagi yalniz metin olarak okuyan
// testler ayristirma hatasini (or. ayni kapsamda iki kez const) gormez. Istemci ve ortak modullerin hepsi node --check'ten
// gecer (yalniz ayristirma; calistirmaz).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../', import.meta.url));

function jsFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...jsFiles(p));
    else if (ent.name.endsWith('.js')) out.push(p);
  }
  return out;
}

const check = (file) => new Promise((resolve) => {
  execFile(process.execPath, ['--check', file], { timeout: 30000 }, (err, _out, errOut) => resolve(err ? `${path.relative(ROOT, file)}: ${String(errOut || err.message).split('\n').slice(0, 5).join(' | ')}` : null));
});

test('public/js ve shared altindaki her modul ayristirilir (node --check)', async () => {
  const files = [...jsFiles(path.join(ROOT, 'public', 'js')), ...jsFiles(path.join(ROOT, 'shared'))];
  assert.ok(files.length > 100, `dosya sayisi ${files.length}`);
  const errors = [];
  for (let i = 0; i < files.length; i += 8) {
    const part = await Promise.all(files.slice(i, i + 8).map(check));
    errors.push(...part.filter(Boolean));
  }
  assert.deepEqual(errors, []);
});
