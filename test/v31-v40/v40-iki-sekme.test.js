// Nomos: kurgusal Model BM kriz haritasi. Ayni bulten iki sekmede bir kez calar: gec kalan sekme oteki sekmenin "caldim" duyurusunu
// duyar. Kanal ilk uyarida degil, modul kurulurken acilmali (v40 kapanisi, duman s18).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';

const ROOT = new URL('../../', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('/shared/')) return next(new URL('.' + specifier, ROOT).href, context);
    return next(specifier, context);
  },
});

const { createAlertClaimer } = await import('../../public/js/notify-core.js');

const bekle = (ms) => new Promise((r) => setTimeout(r, ms));

test('gec sekme: kanali bastan dinliyorsa susar; ilk uyarida acarsa ikisi de calar', async () => {
  const kur = (ad, tabId) => { const c = new BroadcastChannel(ad); return { c, claimer: createAlertClaimer({ channel: c, tabId, electMs: 40 }) }; };
  const a = kur('zm-v40-1', 'b');
  const b = kur('zm-v40-1', 'a');
  assert.equal(await a.claimer.claim('k'), true);
  await bekle(30);
  assert.equal(await b.claimer.claim('k'), false);
  const c = kur('zm-v40-2', 'b');
  assert.equal(await c.claimer.claim('k'), true);
  const d = kur('zm-v40-2', 'a'); // eski hal: kanal gec acildi
  assert.equal(await d.claimer.claim('k'), true);
  for (const x of [a, b, c, d]) x.c.close();
  const src = fs.readFileSync(new URL('../../public/js/notify.js', import.meta.url), 'utf8');
  assert.match(src, /inited = true;\s+(?:\/\/[^\n]*\s+)*alertClaimer\(\);/);
});
