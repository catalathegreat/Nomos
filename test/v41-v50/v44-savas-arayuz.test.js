// Nomos: kurgusal Model BM kriz haritasi (zararsiz egitim yazilimi). SPEC-v44 1.2, 1.4 ve 1.5 arayuzunun saf parcalari: cekilme satirlari
// ve kutunun ilk hali, ikon boyunun km karsiligi, cikarma kutusunun gorunme kosulu, teslim rozeti, denge secenekleri. Ekran: duman s48.
import '../yardimcilar/v25-komutanlik-ortak.js'; // sahte DOM
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { BALANCE_LIMITS } from '../../shared/strike.js';

const R = await import('../../public/js/retreat.js');
const battle = await import('../../public/js/battle.js');
const render = await import('../../public/js/render.js');
const { SIEGE_CHOICES } = await import('../../public/js/panels/war-choice.js');
const read = (rel) => fs.readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');

test('cekilme: satir metinleri, uygulanmis ve uygulanmamis', () => {
  assert.equal(R.retreatLine({ itemId: 'x', km: 12.3 }, 'Kızıl Ordu', false), 'Kızıl Ordu: 12 km geri çekilir');
  assert.equal(R.retreatLine({ itemId: 'x', km: 12.3 }, 'Kızıl Ordu', true), 'Kızıl Ordu: 12 km geri çekildi');
  assert.equal(R.retreatLine({ itemId: 'x', km: 90, home: true }, 'Çıkan', false), 'Çıkan çıktığı yere döner');
  assert.match(R.retreatLine({ itemId: 'x', reason: 'room' }, 'Adadaki', false), /^Adadaki yerinde kalır: çekilecek yer yok/);
  for (const reason of ['fort', 'place', 'room', 'hidden', 'unchecked']) assert.ok(R.retreatLine({ reason }, 'A', true).startsWith('A yerinde kaldı: '));
});

test('kutu acik gelir; komitede son uygulanan secimi izler, kutusuz uygulanan rapor sayilmaz', () => {
  const b = (appliedAt, done, applied = true) => ({ applied, appliedAt, retreat: { moves: [], stayed: [], ...(done === undefined ? {} : { done }) } });
  assert.equal(R.retreatDefault([]), true);
  assert.equal(R.retreatDefault([b(1, true), b(2, false), b(3, undefined), { applied: true, appliedAt: 4 }, b(5, true, false)]), false);
  assert.equal(R.retreatDefault([b(1, false), b(2, true)]), true);
});

test('ikon boyunun km karsiligi yakinlasinca kuculur; harita yoksa alan gonderilmez', () => {
  const map = (z, lat) => ({ getZoom: () => z, getCenter: () => ({ lat, lng: 30 }) });
  assert.ok(R.iconKm(map(6, 39)) > 80 && R.iconKm(map(12, 39)) < 2);
  assert.equal(R.iconKm(null), undefined);
});

test('cikarma kutusu: ulkeler yuklenmeden ve kimse taarruzda degilken kapali; istek yalniz kutu gorunurken alani tasir', () => {
  const st = { advance: true, landing: true, a: new Set(['a']), b: new Set(['b']), postureA: 'attack', outlook: { attacking: true, plan: { moves: [{ itemId: 'a', from: { lat: 36, lng: 32.8 }, to: { lat: 35.3, lng: 33.3 } }] } } };
  assert.equal(battle.landingOpen(st), false);
  assert.deepEqual(battle.advanceParams(st), { advance: true });
  assert.deepEqual(battle.advanceParams({ ...st, advance: false }), {});
  assert.equal(battle.advanceVerb({ landing: true, km: '93 km' }), 'denizden çıktı, 93 km');
});

test('teslim rozeti yalniz sinirda; sarsilma rozetinin yerinde; gizli gorunumde ve denge kapaliyken yok', async () => {
  const { store } = await import('../../public/js/store.js');
  const item = { id: 'i1', type: 'marker', cutOff: true, shaken: true, ammo: 0, siege: { days: 55, through: '2026-03-01' }, forces: [{ typeId: 'u', count: 5 }] };
  const was = store.raw.balance;
  try {
    store.raw.balance = { siegeDrain: 0 };
    assert.equal(render.yieldTip(item), '');
  } finally { store.raw.balance = was; }
  assert.equal(render.yieldTip(item, { secretHidden: true }), '');
  assert.match(read('public/js/render.js'), /if \(yielding\) html \+= .*zm-yield-badge[^\n]*\n {2}else if \(showShakenBadge/);
});

test('denge: dort yazili secenek sinirlarin icinde, 0 ve hazir deger var', () => {
  const [lo, hi] = BALANCE_LIMITS.siegeDrain;
  assert.deepEqual(SIEGE_CHOICES.map((c) => c.value), [0, 0.5, 1, 2]);
  assert.ok(SIEGE_CHOICES.every((c) => c.value >= lo && c.value <= hi));
  assert.match(read('public/js/panels/war.js'), /keys: \['ammoUse', 'supplyRange', 'siegeDrain', 'repairDays'\]/);
});

test('sozcukler: uzun cizgi, kivrik tirnak, "tur", "round", "faction" yok', () => {
  for (const f of ['public/js/retreat.js', 'public/js/sea-path.js', 'shared/landing.js', 'shared/siege.js', 'server/retreat.js']) {
    const src = read(f);
    assert.ok(!/—|“|”|’/.test(src), f);
    for (const [, text] of src.matchAll(/['"`]((?:[^'"`\\\n]|\\.){12,})['"`]/g)) assert.ok(!/\btur\b|\brounds?\b|\bfaction\b/i.test(text), `${f}: ${text}`);
  }
});
