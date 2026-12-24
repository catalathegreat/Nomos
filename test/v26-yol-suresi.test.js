// Zorby Map: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v12 3.2 "sure bittiyse aranmaz":
// zamanlayici Date.now sinira varmadan once tetiklenirse (Windows) artik butceyle dolasma yolu aranmamali.
// v26 kapanisinda tam npm test kosusunda v12-ilerleme2 bir kez bu yuzden dustu; burada saat dondurularak belirlenimci.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkAdvancePaths } from '../server/war-runner.js';

test('bekleme sure doldugu icin bittiyse saat geride kalsa da dolasma yolu aranmaz', async () => {
  const planOf = (blocked) => ({
    moves: blocked.a1 ? [] : [{ itemId: 'a1', from: { lat: 0, lng: 0 }, to: { lat: 0, lng: 1 } }],
    stayed: blocked.a1 ? [{ itemId: 'a1', reason: 'water' }] : [],
  });
  const realNow = Date.now;
  const t0 = realNow();
  Date.now = () => t0; // saat ilerlemez: zamanlayici tetiklendiginde kalan butce hala waitMs gorunur
  let asked = 0;
  try {
    const r = await checkAdvancePaths({
      planOf, waitMs: 20,
      pathWater: (from, to, opts) => (opts && opts.approx ? Promise.resolve({ waterKm: 9, endWater: false, approx: true }) : new Promise(() => {})),
      landRoute: async () => { asked += 1; return { via: [{ lat: 0.3, lng: 0.2 }], km: 50 }; },
    });
    assert.equal(asked, 0, 'sure bitti: arama yok');
    assert.deepEqual(Object.keys(r.blocked), ['a1']);
    assert.equal('routes' in r, false);
  } finally {
    Date.now = realNow;
  }
});

test('yol denetimi zamaninda donerse dolasma yolu eskisi gibi aranir', async () => {
  const planOf = (blocked, routes = {}) => ({
    moves: blocked.a1 && !routes.a1 ? [] : [{ itemId: 'a1', from: { lat: 0, lng: 0 }, to: { lat: 0, lng: 1 } }],
    stayed: blocked.a1 && !routes.a1 ? [{ itemId: 'a1', reason: 'water' }] : [],
  });
  let asked = 0;
  const r = await checkAdvancePaths({
    planOf, waitMs: 5000,
    pathWater: async () => ({ waterKm: 9, endWater: false, approx: false }),
    landRoute: async () => { asked += 1; return { via: [{ lat: 0.3, lng: 0.2 }], km: 50 }; },
  });
  assert.equal(asked, 1);
  assert.ok(r.routes && r.routes.a1);
});
